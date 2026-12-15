import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { accounts, dateAdd, TODAY, EOD } from '../shared.ts'
import { createHash } from 'node:crypto'

export const hash = (s: string) => createHash('sha256').update(s).digest('hex')
export const code = (prefix: string, n: number) => prefix + String(n).padStart(2, '0')
export type Row = Record<string, any>
export class Store {
  db: DatabaseSync
  constructor(path: string) {
    this.db = new DatabaseSync(path)
    this.db.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'))
    if (!this.one('SELECT 1 FROM feeds')) this.transaction(() => this.reset())
  }
  run(sql: string, ...params: SQLInputValue[]) {
    return this.db.prepare(sql).run(...params)
  }
  one(sql: string, ...params: SQLInputValue[]) {
    return this.db.prepare(sql).get(...params) as Row | undefined
  }
  all(sql: string, ...params: SQLInputValue[]) {
    return this.db.prepare(sql).all(...params) as Row[]
  }
  transaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const value = fn()
      this.db.exec('COMMIT')
      return value
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }
  next(table: string, prefix: string) {
    return code(
      prefix,
      this.one('SELECT COUNT(*) n FROM ' + table + ' WHERE id LIKE ?', prefix + '%')!.n + 1,
    )
  }
  reset() {
    for (const table of [
      'outbox',
      'audit',
      'receipts',
      'exports',
      'reversals',
      'sales',
      'offers',
      'reviews',
      'entries',
      'feeds',
      'prices',
      'mappings',
      'batches',
      'grants',
      'sessions',
      'assistance_preferences',
      'consents',
      'challenges',
    ])
      this.run('DELETE FROM ' + table)
    for (const user of accounts)
      for (const gp of user.gps)
        this.run(
          'INSERT INTO grants(id,user,role,village) VALUES(?,?,?,?)',
          user.id + '-' + gp,
          user.id,
          user.role,
          gp,
        )
    this.run(
      "INSERT INTO grants(id,user,role,village,active) VALUES('O01-DOR','O01','gp','DOR',0),('B03-PIM','B03','buyer','PIM',0)",
    )
    const add = (
      id: string,
      owner: string,
      gp: string,
      pr: string,
      q: number,
      rate: number | null = null,
      expiry = EOD,
      notes = '',
    ) =>
      this.run(
        'INSERT INTO entries(id,kind,owner,actor,village,product,day,total,remaining,unit,rate,notes,state,expiresAt) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
        id,
        id[0] === 'L' ? 'listings' : 'requests',
        owner,
        owner,
        gp,
        pr,
        TODAY,
        q * 10000,
        q * 10000,
        'q',
        rate && rate * 100,
        notes,
        id === 'L03' ? 'withdrawn' : 'open',
        expiry,
      )
    add('L01', 'F02', 'PIM', 'ON', 10, null, EOD, 'Dry, sorted, 50 kg bags')
    add('L02', 'F03', 'PIM', 'ON', 8, 2250)
    add('L03', 'F02', 'PIM', 'ON', 7)
    add('L04', 'F01', 'PIM', 'TO', 20, 1500)
    add('L05', 'F03', 'PIM', 'MZ', 30)
    add('L06', 'F04', 'DOR', 'ON', 25)
    add('L07', 'F05', 'DOR', 'TO', 14)
    add('L08', 'F05', 'DOR', 'MZ', 16, 2000)
    add('R01', 'B01', 'PIM', 'ON', 24, 2300, TODAY + 'T18:00:00+05:30')
    add('R02', 'B02', 'PIM', 'ON', 18, null, TODAY + 'T20:00:00+05:30')
    add('R03', 'B01', 'PIM', 'ON', 10, null, TODAY + 'T09:00:00+05:30')
    add('R04', 'B02', 'PIM', 'TO', 20, 1500)
    add('R05', 'B01', 'PIM', 'MZ', 22)
    add('R06', 'B01', 'DOR', 'ON', 20)
    add('R07', 'B02', 'DOR', 'TO', 18)
    add('R08', 'B02', 'DOR', 'MZ', 25)
    this.run(
      "INSERT INTO reviews(id,village,kind,target,actor,reason) VALUES('V01','PIM','buyer','B03','O02','Kisan Agro Mart'),('V02','PIM','flag','L05','O02','Check listing notes')",
    )
    for (const [market, base, clock] of [
      ['BAR', [2200, 1450, 2050], '09:40'],
      ['PUN', [2350, 1600, 2120, 1780], '09:55'],
    ] as const) {
      this.run("INSERT INTO feeds VALUES(?,'fresh',?,1)", market, TODAY + 'T' + clock + ':00+05:30')
      const batch = market + '-1215'
      base.forEach((rate, index) => {
        const product = ['ON', 'TO', 'MZ', 'ONB'][index]
        this.run("INSERT INTO mappings VALUES(?,?,?,'INR/q',1)", product, market, product)
        for (let i = 0; i < (index === 3 ? 7 : 30); i++) {
          const date = dateAdd(TODAY, -i)
          if (
            (i >= 7 && new Date(date).getUTCDay() === 0) ||
            (i === 18 && market === 'PUN' && product === 'TO')
          )
            continue
          const delta =
            market === 'BAR' ? [0, -60, -30, -110, -160, -90, -130] : [0, 40, -40, -20, -90, -140, -60]
          const modal =
            (rate +
              (delta[i] ?? Math.round(Math.sin(i * 1.1 + index) * 11 + Math.cos(i * 0.31) * 6) * 10)) *
            100
          this.run(
            'INSERT INTO prices VALUES(?,?,?,?,?,?,1,?)',
            market,
            product,
            date,
            modal - 20000,
            modal,
            modal + 20000,
            batch,
          )
        }
      })
      this.run(
        "INSERT INTO batches VALUES(?,?,?,?,0,'[]','[]','published')",
        batch,
        hash(batch),
        market,
        base.length * 7,
      )
      this.run(
        "INSERT INTO audit(actor,action,target,at,requestId) VALUES('system','import',?,?,?)",
        batch,
        TODAY + 'T' + clock + ':00+05:30',
        batch,
      )
    }
  }
}
