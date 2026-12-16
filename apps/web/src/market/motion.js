/* 3D motion: card tilt, stage orbit and background parallax. Fine pointers only, off with reduced motion. */
export function startMotion(){
 if(!matchMedia('(hover:hover) and (pointer:fine)').matches||matchMedia('(prefers-reduced-motion: reduce)').matches)return;
 const bg=document.querySelector('.bgfx');let cur=null,stg=null,raf=0,ev=null;
 const reset=el=>{el.classList.remove('t3d');el.style.transform=''};
 const step=()=>{raf=0;if(!ev)return;
  bg&&(bg.style.setProperty('--px',(ev.clientX/innerWidth-.5).toFixed(3)),bg.style.setProperty('--py',(ev.clientY/innerHeight-.5).toFixed(3)));
  if(stg){const r=stg.getBoundingClientRect(),w=stg.querySelector('.world');const px=(ev.clientX-r.left)/r.width-.5,py=(ev.clientY-r.top)/r.height-.5;
   w.style.setProperty('--ry',(-24+px*14).toFixed(1)+'deg');w.style.setProperty('--rx',(-16-py*6).toFixed(1)+'deg')}
  if(!cur)return;const r=cur.getBoundingClientRect();
  const px=(ev.clientX-r.left)/r.width,py=(ev.clientY-r.top)/r.height;
  const busy=!!stg||cur.matches('form')||!!cur.querySelector('input,select,textarea');
  const max=busy?0:Math.max(1.2,Math.min(7,2600/r.width));
  cur.style.setProperty('--mx',(px*100).toFixed(1)+'%');cur.style.setProperty('--my',(py*100).toFixed(1)+'%');
  cur.style.transform=`perspective(1100px) rotateX(${((.5-py)*max).toFixed(2)}deg) rotateY(${((px-.5)*max).toFixed(2)}deg) translateY(-4px)`};
 document.addEventListener('pointermove',e=>{
  const el=e.target.closest&&e.target.closest('main .card:not(.id), main .offer');
  if(el!==cur){if(cur)reset(cur);cur=el;if(cur)cur.classList.add('t3d')}
  const sg=e.target.closest&&e.target.closest('.stage');
  if(sg!==stg){if(stg){const w=stg.querySelector('.world');w&&(w.style.removeProperty('--ry'),w.style.removeProperty('--rx'))}stg=sg}
  ev=e;if(!raf)raf=requestAnimationFrame(step)},{passive:true});
 document.addEventListener('pointerleave',()=>{if(cur)reset(cur);cur=null;stg=null});
 addEventListener('hashchange',()=>{cur=null;stg=null});
}
