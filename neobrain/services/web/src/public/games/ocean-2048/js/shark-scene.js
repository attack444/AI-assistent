const o=`
<svg class="sa-scene" viewBox="0 0 1000 700" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs>
        <linearGradient id="saBody" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stop-color="#7fa6bd"/>
            <stop offset="0.45" stop-color="#446a82"/>
            <stop offset="1" stop-color="#17303f"/>
        </linearGradient>
        <linearGradient id="saBelly" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stop-color="#c9d8e1"/>
            <stop offset="1" stop-color="#eef5f9"/>
        </linearGradient>
        <linearGradient id="saFin" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stop-color="#5d849c"/>
            <stop offset="1" stop-color="#23465b"/>
        </linearGradient>
        <radialGradient id="saMaw" cx="0.15" cy="0.5" r="0.9">
            <stop offset="0" stop-color="#7a1420"/>
            <stop offset="0.6" stop-color="#3d0810"/>
            <stop offset="1" stop-color="#1a0307"/>
        </radialGradient>
    </defs>

    <g class="sa-shark">
        <!-- \u0425\u0432\u043E\u0441\u0442 -->
        <path d="M-438 -18 L-520 -104 L-498 6 L-524 116 L-438 34 Z"
              fill="url(#saFin)" stroke="#08222e" stroke-width="6" stroke-linejoin="round"/>

        <!-- \u0422\u0435\u043B\u043E -->
        <path d="M0 0 C-42 -92 -205 -124 -342 -72 C-392 -52 -424 0 -442 32
                 C-338 92 -160 112 -52 56 C-32 36 -12 16 0 0 Z"
              fill="url(#saBody)" stroke="#08222e" stroke-width="7" stroke-linejoin="round"/>

        <!-- \u0421\u0432\u0435\u0442\u043B\u043E\u0435 \u0431\u0440\u044E\u0445\u043E -->
        <path d="M-52 56 C-160 112 -338 92 -442 32 C-330 54 -178 62 -52 56 Z"
              fill="url(#saBelly)" opacity="0.9"/>

        <!-- \u0421\u043F\u0438\u043D\u043D\u043E\u0439 \u043F\u043B\u0430\u0432\u043D\u0438\u043A -->
        <path d="M-212 -92 L-252 -196 L-304 -84 Z"
              fill="url(#saFin)" stroke="#08222e" stroke-width="6" stroke-linejoin="round"/>

        <!-- \u0413\u0440\u0443\u0434\u043D\u043E\u0439 \u043F\u043B\u0430\u0432\u043D\u0438\u043A -->
        <path d="M-122 46 L-168 126 L-76 64 Z"
              fill="url(#saFin)" stroke="#08222e" stroke-width="6" stroke-linejoin="round"/>

        <!-- \u041F\u0430\u0441\u0442\u044C \u0438 \u0433\u043E\u0440\u043B\u043E -->
        <path class="sa-maw" d="M6 -4 C-76 -50 -158 -36 -176 10 C-124 58 -28 48 6 -4 Z"
              fill="url(#saMaw)" stroke="#2a060c" stroke-width="3"/>
        <path d="M-30 26 C-78 42 -126 40 -158 20 C-118 34 -74 34 -30 26 Z"
              fill="#9c2b40" opacity="0.85"/>

        <!-- \u0412\u0435\u0440\u0445\u043D\u044F\u044F \u0447\u0435\u043B\u044E\u0441\u0442\u044C: \u043D\u043E\u0441 \u0438 \u0432\u0435\u0440\u0445\u043D\u0438\u0435 \u0437\u0443\u0431\u044B -->
        <g class="sa-jaw-upper">
            <path d="M0 -2 C-62 -26 -116 -20 -136 -6 L-126 6 C-82 -4 -40 -2 0 -2 Z"
                  fill="#9dbccd" stroke="#08222e" stroke-width="5" stroke-linejoin="round"/>
            <path d="M-18 1 L-24 16 L-30 1 L-36 16 L-42 1 L-48 16 L-54 1 L-60 16 L-66 1 L-72 16 L-78 1 L-84 16 L-90 2"
                  fill="#ffffff" stroke="#08222e" stroke-width="2.5" stroke-linejoin="round"/>
        </g>

        <!-- \u041D\u0438\u0436\u043D\u044F\u044F \u0447\u0435\u043B\u044E\u0441\u0442\u044C: \u043F\u043E\u0434\u0431\u043E\u0440\u043E\u0434\u043E\u043A \u0438 \u043D\u0438\u0436\u043D\u0438\u0435 \u0437\u0443\u0431\u044B -->
        <g class="sa-jaw-lower">
            <path d="M0 4 C-56 22 -112 34 -132 22 L-122 8 C-80 16 -38 10 0 4 Z"
                  fill="url(#saBelly)" stroke="#08222e" stroke-width="5" stroke-linejoin="round"/>
            <path d="M-18 4 L-24 -10 L-30 4 L-36 -10 L-42 4 L-48 -10 L-54 4 L-60 -10 L-66 4 L-72 -10 L-78 4 L-84 -10 L-90 4"
                  fill="#ffffff" stroke="#08222e" stroke-width="2.5" stroke-linejoin="round"/>
        </g>

        <!-- \u0413\u043B\u0430\u0437 -->
        <ellipse cx="-58" cy="-52" rx="10" ry="8" fill="#08141c"/>
        <circle cx="-60" cy="-54" r="2.4" fill="#ffd166"/>
        <circle cx="-61" cy="-55" r="1" fill="#ffffff"/>
        <path d="M-44 -62 Q-58 -68 -72 -58" fill="none" stroke="#08222e" stroke-width="4" stroke-linecap="round"/>

        <!-- \u0416\u0430\u0431\u0440\u044B -->
        <path d="M-148 -34 Q-140 -18 -148 0 M-162 -32 Q-154 -16 -162 4 M-176 -28 Q-168 -12 -176 8"
              fill="none" stroke="rgba(8,20,28,.55)" stroke-width="5" stroke-linecap="round"/>

        <!-- \u0428\u0440\u0430\u043C\u044B -->
        <path d="M-250 -34 L-228 -12 M-236 -42 L-214 -20"
              fill="none" stroke="rgba(230,244,250,.35)" stroke-width="3" stroke-linecap="round"/>
    </g>
</svg>`;function t(e){return e.insertAdjacentHTML("afterbegin",o),{scene:e.querySelector(".sa-scene"),shark:e.querySelector(".sa-shark"),upper:e.querySelector(".sa-jaw-upper"),lower:e.querySelector(".sa-jaw-lower")}}export{o as SHARK_SVG,t as mountSharkScene};
