/* Static page frame of the approved design. The screens are drawn into it by portal.js. */
export const SHELL = `<div class="bgfx" aria-hidden="true"><i></i><i></i><i></i></div>
<a class="skip" href="#main">Skip to content</a>
<div class="app">
 <header class="top">
  <div class="topin" id="top"></div>
 </header>
 <div class="util" id="util"></div>
 <div class="tick" id="tick" aria-label="Market price ticker"></div>
 <main id="main" tabindex="-1">Loading demo…</main>
</div>
<nav class="bnav" id="bnav" aria-label="Quick"></nav>
<div class="mod" id="mod" hidden role="dialog" aria-modal="true" aria-labelledby="mt"><div class="card" id="modc"></div></div>
<div class="sr" id="live" aria-live="polite"></div>`;
