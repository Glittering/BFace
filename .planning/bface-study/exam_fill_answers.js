(()=>{const ans={"1": 2, "2": 2, "3": 1, "4": 2, "5": 2, "6": 3, "7": 2, "8": 2, "9": 3, "10": 1, "11": 4, "12": 1, "13": 2, "14": 4, "15": 2, "16": 3, "17": 2, "18": 4, "19": 1, "20": 2, "21": 3, "22": 4, "23": 2, "24": 1, "25": 4, "26": 3, "27": 2, "28": 4, "29": 1, "30": 2};
const log=[];let miss=[];
for (const [n,v] of Object.entries(ans)) {
  const inp=document.getElementById('q'+n+'_'+v);
  if(!inp){miss.push('input '+n+'_'+v);continue;}
  const a=inp.nextElementSibling;
  if(a) a.click(); else inp.click();
  log.push(n);
}
const groups={};
for(let n=1;n<=30;n++){const c=document.querySelector('input[name=q'+n+']:checked');groups[n]=c?Number(c.value):null;}
return {clicked:log.length, missing:miss, groups, wrong:Object.keys(ans).filter(n=>groups[n]!==ans[n]), submitVisible:getComputedStyle(document.getElementById('ctlNext')).display};})()
