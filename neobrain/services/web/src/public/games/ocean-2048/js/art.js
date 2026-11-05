const r="#062a3a";function t(f){return`<svg class="tile-creature" viewBox="0 0 64 64" fill="none" aria-hidden="true" focusable="false">${f}</svg>`}const c=`stroke="${r}" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"`;function a(f,l,i){return t(`
        <path d="M12 32 L3 22 L3 42 Z" fill="${i}" ${c}/>
        <ellipse cx="33" cy="32" rx="19" ry="12.5" fill="${f}" ${c}/>
        <path d="M29 20 L35 12 L40 21" fill="${l}" ${c}/>
        <path d="M33 40 L37 48 L28 44" fill="${l}" ${c}/>
        <circle cx="44" cy="29" r="2.4" fill="${r}"/>
        <circle cx="44.8" cy="28.4" r="0.8" fill="#fff"/>
    `)}function p(){const f=Array.from({length:10},(l,i)=>{const e=Math.PI*2*i/10,d=32+Math.cos(e)*17,n=32+Math.sin(e)*17,s=32+Math.cos(e)*24,h=32+Math.sin(e)*24;return`<path d="M${d.toFixed(1)} ${n.toFixed(1)} L${s.toFixed(1)} ${h.toFixed(1)}" ${c}/>`}).join("");return t(`
        ${f}
        <circle cx="32" cy="32" r="16" fill="#ffd166" ${c}/>
        <circle cx="38" cy="28" r="3" fill="${r}"/>
        <circle cx="39" cy="27" r="1" fill="#fff"/>
        <path d="M36 39 Q40 42 44 39" ${c}/>
    `)}function $(){return t(`
        <path d="M16 34 Q16 14 32 14 Q48 14 48 34 L48 40 L16 40 Z" fill="#b388ff" ${c}/>
        <path d="M18 39 Q14 48 20 52" ${c}/>
        <path d="M25 40 Q23 50 28 55" ${c}/>
        <path d="M39 40 Q41 50 36 55" ${c}/>
        <path d="M46 39 Q50 48 44 52" ${c}/>
        <circle cx="26" cy="30" r="3" fill="${r}"/>
        <circle cx="38" cy="30" r="3" fill="${r}"/>
        <circle cx="26.8" cy="29.2" r="1" fill="#fff"/>
        <circle cx="38.8" cy="29.2" r="1" fill="#fff"/>
        <path d="M29 37 Q32 39 35 37" ${c}/>
    `)}function M(){return t(`
        <path d="M32 8 L46 32 L32 40 L18 32 Z" fill="#ff8a65" ${c}/>
        <path d="M22 40 Q18 50 22 56" ${c}/>
        <path d="M28 41 Q26 52 30 58" ${c}/>
        <path d="M36 41 Q38 52 34 58" ${c}/>
        <path d="M42 40 Q46 50 42 56" ${c}/>
        <circle cx="27" cy="28" r="2.6" fill="${r}"/>
        <circle cx="37" cy="28" r="2.6" fill="${r}"/>
        <path d="M24 20 L40 20" stroke="#ffd8c8" stroke-width="3" stroke-linecap="round"/>
    `)}function u(){return t(`
        <path d="M16 30 Q12 24 16 20 Q22 18 24 24" fill="#ff6f91" ${c}/>
        <path d="M48 30 Q52 24 48 20 Q42 18 40 24" fill="#ff6f91" ${c}/>
        <ellipse cx="32" cy="34" rx="17" ry="12" fill="#ff6f91" ${c}/>
        <path d="M18 42 L12 48" ${c}/>
        <path d="M26 45 L22 52" ${c}/>
        <path d="M46 42 L52 48" ${c}/>
        <path d="M38 45 L42 52" ${c}/>
        <path d="M24 24 L24 18" ${c}/>
        <path d="M40 24 L40 18" ${c}/>
        <circle cx="24" cy="16" r="2.6" fill="${r}"/>
        <circle cx="40" cy="16" r="2.6" fill="${r}"/>
        <path d="M27 36 Q32 39 37 36" ${c}/>
    `)}function L(){return t(`
        <path d="M32 52 C12 52 8 32 20 20 C32 8 54 16 56 34 C58 48 44 52 36 46 C29 41 31 30 39 29" fill="#f4a261" ${c}/>
        <path d="M32 52 C20 52 14 38 22 28 C30 18 46 22 46 34" stroke="#c97b3f" stroke-width="2.5" stroke-linecap="round"/>
        <circle cx="32" cy="52" r="3" fill="#c97b3f"/>
    `)}function k(){return t(`
        <ellipse cx="34" cy="34" rx="20" ry="15" fill="#66bb6a" ${c}/>
        <path d="M34 19 L34 49 M18 34 L50 34 M23 23 L45 45 M45 23 L23 45" stroke="#3f8f4a" stroke-width="2.4" stroke-linecap="round"/>
        <circle cx="14" cy="30" r="6" fill="#8bd48f" ${c}/>
        <circle cx="12.5" cy="28.5" r="1.6" fill="${r}"/>
        <path d="M18 46 L12 52 M50 46 L56 52" ${c}/>
    `)}function x(){return t(`
        <path d="M8 40 C16 18 40 12 56 24 C50 26 46 30 42 38 C36 48 20 50 8 40 Z" fill="#4dd0e1" ${c}/>
        <path d="M30 20 L34 8 L40 20" fill="#28a7b8" ${c}/>
        <circle cx="46" cy="26" r="2.2" fill="${r}"/>
        <path d="M52 30 Q48 32 46 30" ${c}/>
    `)}function y(){return t(`
        <path d="M4 36 C14 22 38 18 58 28 C50 34 40 38 30 42 C20 46 10 44 4 36 Z" fill="#90a4ae" ${c}/>
        <path d="M30 22 L34 8 L42 24" fill="#78909c" ${c}/>
        <path d="M18 44 Q24 40 30 44 Q36 40 42 44" stroke="#fff" stroke-width="3" stroke-linecap="round"/>
        <circle cx="48" cy="30" r="2.4" fill="${r}"/>
        <circle cx="48.8" cy="29.2" r="0.8" fill="#fff"/>
    `)}function Q(){return t(`
        <path d="M20 22 L14 8 L26 16" fill="#ffd700" ${c}/>
        <path d="M44 22 L50 8 L38 16" fill="#ffd700" ${c}/>
        <path d="M16 34 Q16 18 32 18 Q48 18 48 34 Q48 48 32 48 Q16 48 16 34 Z" fill="#ffd700" ${c}/>
        <path d="M22 44 L18 52 M42 44 L46 52" ${c}/>
        <circle cx="26" cy="32" r="3" fill="${r}"/>
        <circle cx="38" cy="32" r="3" fill="${r}"/>
        <circle cx="26.8" cy="31" r="1" fill="#fff"/>
        <circle cx="38.8" cy="31" r="1" fill="#fff"/>
        <path d="M28 40 Q32 43 36 40" ${c}/>
        <path d="M16 30 Q10 28 8 22 M48 30 Q54 28 56 22" stroke="#ffd700" stroke-width="3" stroke-linecap="round"/>
    `)}function w(){return t(`
        <path d="M12 48 L12 22 L24 34 L32 16 L40 34 L52 22 L52 48 Z" fill="#ffca28" ${c}/>
        <path d="M16 48 L48 48" stroke="#c98f00" stroke-width="4" stroke-linecap="round"/>
        <circle cx="32" cy="38" r="4" fill="#ff6f91" ${c}/>
        <circle cx="20" cy="40" r="3" fill="#4dd0e1" ${c}/>
        <circle cx="44" cy="40" r="3" fill="#4dd0e1" ${c}/>
    `)}function C(){return t(`
        <path d="M6 54 L24 20 L34 34 L42 24 L58 54 Z" fill="#5d4037" ${c}/>
        <path d="M24 20 L30 30 L34 34 L38 29 L42 24" stroke="#ff7043" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M28 26 Q32 18 27 12 M36 26 Q40 18 45 14" stroke="#ffab91" stroke-width="2.5" stroke-linecap="round"/>
        <circle cx="24" cy="20" r="2.4" fill="#ffca28"/>
    `)}const o={2:()=>a("#7ee7c7","#5ed3b0","#4fc3a1"),4:()=>a("#4fc3f7","#29a3d1","#2196c9"),8:p,16:$,32:M,64:u,128:L,256:k,512:x,1024:y,2048:Q,4096:w,8192:C};function b(f){return(o[f]||o[2])()}function Z(f){return{2:"#7ee7c7",4:"#4fc3f7",8:"#ffd166",16:"#b388ff",32:"#ff8a65",64:"#ff6f91",128:"#f4a261",256:"#66bb6a",512:"#4dd0e1",1024:"#90a4ae",2048:"#ffd700",4096:"#ffca28",8192:"#ff7043"}[f]||"#7ee7c7"}function v(){return`<svg class="shark-svg" viewBox="0 0 64 64" fill="none" aria-hidden="true" focusable="false">
        <path d="M4 38 C14 22 40 18 60 30 C52 34 44 38 36 42 C24 48 12 46 4 38 Z" fill="#8fa6b8" stroke="#062a3a" stroke-width="3" stroke-linejoin="round"/>
        <path d="M34 23 L38 6 L49 27" fill="#6f8798" stroke="#062a3a" stroke-width="3" stroke-linejoin="round"/>
        <path d="M8 39 Q18 45 30 39" stroke="#062a3a" stroke-width="3" stroke-linecap="round"/>
        <path d="M26 41 L30 47 L34 41 L38 47 L42 41 L46 47" fill="#ffffff" stroke="#062a3a" stroke-width="2" stroke-linejoin="round"/>
        <circle cx="51" cy="31" r="2.4" fill="#062a3a"/>
        <circle cx="51.8" cy="30.2" r="0.8" fill="#fff"/>
        <path d="M56 34 Q60 36 62 33" stroke="#062a3a" stroke-width="2.5" stroke-linecap="round"/>
    </svg>`}export{v as sharkArt,b as tileArt,Z as tileColor};
