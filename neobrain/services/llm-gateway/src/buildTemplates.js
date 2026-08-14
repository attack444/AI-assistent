// =============================================================================
//  Шаблоны артефактов для MOCK-провайдера (тест пайплайна без ключей API).
//  Возвращают реальный, рабочий, самодостаточный index.html.
//  С реальным ключом DeepSeek эти шаблоны НЕ используются — код генерирует модель.
// =============================================================================

const SNAKE_GAME = `<!DOCTYPE html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Змейка · 5MB2</title><style>
  body{margin:0;background:#060806;color:#eef6ef;font-family:system-ui,sans-serif;display:flex;flex-direction:column;align-items:center;gap:12px;padding:16px}
  h1{color:#76b900;margin:8px 0}
  canvas{background:#0a100c;border:2px solid #76b900;border-radius:8px;box-shadow:0 0 24px rgba(118,185,0,.35);touch-action:none}
  .score{font-size:20px}.hint{color:#9aada0;font-size:14px}
</style></head><body>
  <h1>Змейка</h1>
  <div class="score">Счёт: <span id="score">0</span></div>
  <canvas id="c" width="360" height="360"></canvas>
  <div class="hint">Управление: стрелки или WASD. Ешь зелёные яблоки.</div>
<script>
  const cv=document.getElementById('c'),ctx=cv.getContext('2d'),G=18,N=cv.width/G;
  let snake=[{x:9,y:9}],dir={x:1,y:0},food=rndCell(),score=0,alive=true;
  function rndCell(){return{x:Math.floor(Math.random()*N),y:Math.floor(Math.random()*N)}}
  addEventListener('keydown',e=>{const k=e.key.toLowerCase();
    if(k==='arrowup'||k==='w')set(0,-1);else if(k==='arrowdown'||k==='s')set(0,1);
    else if(k==='arrowleft'||k==='a')set(-1,0);else if(k==='arrowright'||k==='d')set(1,0);});
  function set(x,y){if(x===-dir.x&&y===-dir.y)return;dir={x,y}}
  function step(){if(!alive)return;
    const h={x:(snake[0].x+dir.x+N)%N,y:(snake[0].y+dir.y+N)%N};
    if(snake.some(s=>s.x===h.x&&s.y===h.y)){alive=false;draw();return}
    snake.unshift(h);
    if(h.x===food.x&&h.y===food.y){score++;document.getElementById('score').textContent=score;food=rndCell();}
    else snake.pop();
    draw();}
  function draw(){ctx.clearRect(0,0,cv.width,cv.height);
    ctx.fillStyle='#b6f000';ctx.fillRect(food.x*G+2,food.y*G+2,G-4,G-4);
    ctx.fillStyle='#76b900';snake.forEach(s=>ctx.fillRect(s.x*G+1,s.y*G+1,G-2,G-2));
    if(!alive){ctx.fillStyle='rgba(6,8,6,.7)';ctx.fillRect(0,0,cv.width,cv.height);
      ctx.fillStyle='#fff';ctx.font='24px sans-serif';ctx.textAlign='center';
      ctx.fillText('Игра окончена — F5',cv.width/2,cv.height/2);}}
  draw();setInterval(step,120);
</script></body></html>`;

const LANDING_PAGE = `<!DOCTYPE html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Лендинг · 5MB2</title><style>
  :root{--a:#76b900}*{box-sizing:border-box}body{margin:0;font-family:system-ui,sans-serif;color:#eef6ef;background:radial-gradient(800px 400px at 50% -10%,rgba(118,185,0,.12),transparent),#060806}
  .wrap{max-width:820px;margin:0 auto;padding:64px 20px;text-align:center}
  h1{font-size:44px;margin:0 0 12px}.a{color:var(--a)}
  p{color:#9aada0;font-size:18px}.btn{display:inline-block;margin-top:20px;background:var(--a);color:#061006;font-weight:800;padding:12px 22px;border-radius:10px;text-decoration:none}
  .cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:16px;margin-top:40px}
  .card{background:#0a100c;border:1px solid rgba(118,185,0,.16);border-radius:14px;padding:20px}
</style></head><body><div class="wrap">
  <h1>Готовый <span class="a">лендинг</span> за секунды</h1>
  <p>Эта страница сгенерирована автономным ИИ-инженером в песочнице.</p>
  <a class="btn" href="#">Призыв к действию</a>
  <div class="cards"><div class="card"><h3>Быстро</h3><p>Один HTML-файл.</p></div>
  <div class="card"><h3>Безопасно</h3><p>Сборка в изоляции.</p></div>
  <div class="card"><h3>Дёшево</h3><p>Токены под контролем.</p></div></div>
</div></body></html>`;

// Простое определение типа по тексту запроса.
function buildArtifact(prompt) {
  const p = (prompt || "").toLowerCase();
  const isGame = /игр|game|змейк|snake|аркад|платформ|тетрис|канвас|canvas/.test(p);
  const content = isGame ? SNAKE_GAME : LANDING_PAGE;
  return {
    summary: isGame ? "Мини-игра «Змейка» (HTML5 canvas)" : "Простой лендинг (один HTML-файл)",
    files: [{ path: "index.html", content }],
  };
}

module.exports = { buildArtifact, SNAKE_GAME, LANDING_PAGE };
