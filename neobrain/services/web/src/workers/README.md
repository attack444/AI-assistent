# workers/ — заготовка выноса AgentTask из HTTP

## Статус

**Не подключено к production.** HTTP-роут `/api/agent/run` по-прежнему
выполняет `agentController.run()` синхронно. Это сделано намеренно: в
репозитории пока нет consumer'а очереди, и подключение `enqueueAgentTask()`
без worker'а привело бы к зависшим задачам.

## Что уже есть

- `queue.js` — BullMQ-очередь `agent-task` с Zod-валидацией payload.
- `jobId = taskId` — защита от дублей при повторной постановке.
- `attempts: 1` — запрет автоматического повторного списания токенов.
- Переиспользуется Redis-соединение из `src/queue.js`.

## План следующего этапа

1. Перенести `runAgentLoop`/`AgentTask` в отдельный процесс
   `services/agent-worker` (или новый consumer в `services/worker`).
2. Worker:
   - забирает `agent-task`;
   - проверяет ownership/статус задачи;
   - выполняет ту же бизнес-логику, что сейчас в `agentController.run`;
   - пишет `terminalLogs`, `status`, `result`, `costRub`;
   - завершает job только после финального списания/освобождения hold.
3. HTTP-роут:
   - создаёт `AgentTask` со `status=pending`;
   - вызывает `enqueueAgentTask()`;
   - возвращает `taskId` сразу.
4. WebSocket-терминал переключается на события из БД/Redis, а не на
   in-process EventEmitter.
5. После включения worker'а добавить e2e-проверку: задача не выполняется
   дважды при повторной постановке и при рестарте worker'а.

## Ограничения

- Сейчас очередь не имеет consumer'а.
- `QueueEvents` намеренно не создаётся: нечего слушать до появления worker'а.
- Долгий hold и идемпотентность должны быть реализованы на уровне worker'а,
  иначе возможны повторные списания.
