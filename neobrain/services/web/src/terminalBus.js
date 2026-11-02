// Лёгкая шина событий для терминала IDE. Работает только внутри web-процесса:
// один и тот же экземпляр пишет логи AgentTask и отдаёт их WebSocket-клиентам.
const { EventEmitter } = require("events");
const bus = new EventEmitter();
bus.setMaxListeners(0);

function publishTask(taskId, task) {
  if (!taskId) return;
  bus.emit(String(taskId), task);
}
function subscribeTask(taskId, fn) {
  const key = String(taskId);
  bus.on(key, fn);
  return () => bus.off(key, fn);
}
module.exports = { publishTask, subscribeTask };
