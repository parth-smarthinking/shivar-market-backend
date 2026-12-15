import type { Fmt } from './fmt';
export const gapSay = (f: Fmt, d: number, s: number) => {
  const g = d - s;
  return g > 0 ? f.L(`Buyers want ${f.nf(g, 4)} q more than farmers have listed.`, `खरेदीदारांना नोंदवलेल्या मालापेक्षा ${f.nf(g, 4)} क्विं जास्त हवे आहे.`)
    : g < 0 ? f.L(`Farmers have listed ${f.nf(-g, 4)} q more than buyers have requested.`, `खरेदीदारांच्या मागणीपेक्षा ${f.nf(-g, 4)} क्विं जास्त माल नोंदवला आहे.`)
    : d === 0 ? f.L('No open demand or supply for this day yet.', 'या दिवसासाठी अजून मागणी किंवा पुरवठा नाही.')
    : f.L('Demand and supply are equal.', 'मागणी आणि पुरवठा समान आहेत.');
};
