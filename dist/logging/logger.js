import path from 'node:path';
import pino, {} from 'pino';
import pretty from 'pino-pretty';
import pinoRoll from 'pino-roll';
import { env } from '../config/env.js';
import { getContext } from './context.js';
import { PINO_REDACT_PATHS } from './redact.js';
/**
 * Log channels. Each one is written to its own rotating file
 * (logs/<channel>.<yyyy-MM-dd>.<n>.log); everything at level "error" and above
 * is additionally copied to logs/error.<date>.<n>.log.
 */
export const LOG_CHANNELS = ['app', 'http', 'sql', 'activity', 'job'];
const logDir = path.resolve(env.LOG_DIR);
const openStreams = [];
async function rollingFile(name) {
    const stream = await pinoRoll({
        file: path.join(logDir, name),
        frequency: env.LOG_ROTATE_FREQUENCY,
        size: env.LOG_ROTATE_MAX_SIZE,
        dateFormat: env.LOG_ROTATE_FREQUENCY === 'hourly' ? 'yyyy-MM-dd-HH' : 'yyyy-MM-dd',
        limit: { count: env.LOG_RETENTION_FILES },
        mkdir: true,
    });
    openStreams.push(stream);
    return stream;
}
const consoleStream = env.LOG_TO_CONSOLE
    ? env.LOG_PRETTY
        ? pretty({ colorize: true, translateTime: 'SYS:yyyy-mm-dd HH:MM:ss.l', ignore: 'pid,hostname', messageKey: 'msg' })
        : pino.destination(1)
    : undefined;
const errorFile = env.LOG_TO_FILE ? await rollingFile('error') : undefined;
const LEVEL_ORDER = ['trace', 'debug', 'info', 'warn', 'error', 'fatal', 'silent'];
// Console and files filter independently, so the logger itself must let
// through the lowest of the two levels.
const consoleLevel = env.LOG_TO_CONSOLE ? env.LOG_LEVEL : 'silent';
const fileLevel = env.LOG_TO_FILE ? env.LOG_FILE_LEVEL : 'silent';
const loggerLevel = LEVEL_ORDER[Math.min(LEVEL_ORDER.indexOf(consoleLevel), LEVEL_ORDER.indexOf(fileLevel))] ?? 'info';
async function createChannel(channel) {
    const streams = [];
    if (consoleStream && consoleLevel !== 'silent')
        streams.push({ level: consoleLevel, stream: consoleStream });
    if (env.LOG_TO_FILE && fileLevel !== 'silent') {
        streams.push({ level: fileLevel, stream: await rollingFile(channel) });
        if (errorFile)
            streams.push({ level: 'error', stream: errorFile });
    }
    return pino({
        level: loggerLevel,
        base: { app: env.APP_NAME, env: env.NODE_ENV, channel },
        timestamp: pino.stdTimeFunctions.isoTime,
        messageKey: 'msg',
        redact: { paths: PINO_REDACT_PATHS, censor: '[REDACTED]' },
        serializers: { err: pino.stdSerializers.err },
        formatters: { level: (label) => ({ level: label }) },
        // Attach the current request id / caller to every line automatically.
        mixin() {
            const context = getContext();
            if (!context)
                return {};
            return {
                requestId: context.requestId,
                ...(context.actorType ? { actorType: context.actorType, actorId: context.actorId } : {}),
            };
        },
    }, pino.multistream(streams, { dedupe: false }));
}
const channelEntries = await Promise.all(LOG_CHANNELS.map(async (channel) => [channel, await createChannel(channel)]));
export const loggers = Object.fromEntries(channelEntries);
/** General application logger (startup, shutdown, unexpected errors). */
export const logger = loggers.app;
/** Writes any buffered log lines; call before the process exits. */
export function flushLogs() {
    for (const stream of openStreams) {
        try {
            stream.flushSync?.();
        }
        catch {
            // stream already closed
        }
    }
}
//# sourceMappingURL=logger.js.map