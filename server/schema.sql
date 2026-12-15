PRAGMA foreign_keys=ON;
PRAGMA journal_mode=WAL;
PRAGMA busy_timeout=5000;
CREATE TABLE IF NOT EXISTS grants(
 id TEXT PRIMARY KEY, user TEXT NOT NULL, role TEXT NOT NULL, village TEXT NOT NULL,
 active INTEGER DEFAULT 1, version INTEGER DEFAULT 1, UNIQUE(user,role,village)
);
CREATE TABLE IF NOT EXISTS challenges(id TEXT PRIMARY KEY,user TEXT,expires INTEGER,attempts INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,user TEXT,csrf TEXT,expires INTEGER);
CREATE TABLE IF NOT EXISTS assistance_preferences(owner TEXT PRIMARY KEY,allowed INTEGER NOT NULL,version INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS consents(id TEXT PRIMARY KEY,actor TEXT,owner TEXT,village TEXT,expires INTEGER,used INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS entries(
 id TEXT PRIMARY KEY,kind TEXT NOT NULL CHECK(kind IN ('listings','requests')),
 owner TEXT NOT NULL,actor TEXT NOT NULL,village TEXT NOT NULL,product TEXT NOT NULL,day TEXT NOT NULL,
 total INTEGER NOT NULL CHECK(total>0),remaining INTEGER NOT NULL CHECK(remaining BETWEEN 0 AND total),
 unit TEXT NOT NULL,rate INTEGER CHECK(rate>0),notes TEXT NOT NULL DEFAULT '',state TEXT NOT NULL DEFAULT 'open',
 expiresAt TEXT NOT NULL,version INTEGER NOT NULL DEFAULT 1, hidden INTEGER DEFAULT 0
) STRICT;
CREATE INDEX IF NOT EXISTS open_entries ON entries(village,product,day,expiresAt) WHERE state='open' AND hidden=0;
CREATE TABLE IF NOT EXISTS offers(
 id TEXT PRIMARY KEY,listingId TEXT NOT NULL REFERENCES entries(id), requestId TEXT NOT NULL REFERENCES entries(id),
 buyer TEXT NOT NULL,qty INTEGER NOT NULL CHECK(qty>0),rate INTEGER NOT NULL CHECK(rate>0),pickup TEXT NOT NULL,
 expiresAt TEXT NOT NULL,state TEXT DEFAULT 'quoted',version INTEGER DEFAULT 1,replaces TEXT REFERENCES offers(id)
) STRICT;
CREATE UNIQUE INDEX IF NOT EXISTS single_quote ON offers(listingId,buyer) WHERE state='quoted';
CREATE TABLE IF NOT EXISTS sales(
 id TEXT PRIMARY KEY,offerId TEXT UNIQUE NOT NULL REFERENCES offers(id),farmer TEXT NOT NULL,
 qty INTEGER NOT NULL CHECK(qty>0),rate INTEGER NOT NULL CHECK(rate>0),gross INTEGER NOT NULL,
 soldAt TEXT NOT NULL,bar INTEGER,pun INTEGER
) STRICT;
CREATE TABLE IF NOT EXISTS reversals(sale TEXT PRIMARY KEY REFERENCES sales(id),actor TEXT, reason TEXT, reversedAt TEXT);
CREATE TABLE IF NOT EXISTS reviews(id TEXT PRIMARY KEY,village TEXT,kind TEXT,target TEXT,actor TEXT,reason TEXT,state TEXT DEFAULT 'pending',version INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS feeds(market TEXT PRIMARY KEY,status TEXT,checkedAt TEXT,version INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS mappings(external TEXT,market TEXT,product TEXT,unit TEXT,version INTEGER,PRIMARY KEY(external,market,version));
CREATE TABLE IF NOT EXISTS batches(id TEXT PRIMARY KEY,checksum TEXT UNIQUE,market TEXT,accepted INTEGER,rejected INTEGER,errors TEXT,rows TEXT,state TEXT);
CREATE TABLE IF NOT EXISTS prices(
 market TEXT,product TEXT,date TEXT,min INTEGER,modal INTEGER,max INTEGER,revision INTEGER,source TEXT,
 PRIMARY KEY(market,product,date,revision),CHECK(min>0 AND min<=modal AND modal<=max)
);
CREATE TABLE IF NOT EXISTS exports(id TEXT PRIMARY KEY,actor TEXT,village TEXT,expires INTEGER,format TEXT,content TEXT);
CREATE TABLE IF NOT EXISTS receipts(actor TEXT,route TEXT,key TEXT,hash TEXT,body TEXT,PRIMARY KEY(actor,route,key));
CREATE TABLE IF NOT EXISTS audit(seq INTEGER PRIMARY KEY,actor TEXT,action TEXT,target TEXT,village TEXT,reason TEXT,at TEXT,requestId TEXT);
CREATE TABLE IF NOT EXISTS outbox(seq INTEGER PRIMARY KEY,event TEXT,entity TEXT,at TEXT);
