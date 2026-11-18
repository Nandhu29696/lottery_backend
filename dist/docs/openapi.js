import { extendZodWithOpenApi, OpenApiGeneratorV31, OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import { z } from 'zod';
import { env } from '../config/env.js';
extendZodWithOpenApi(z);
/**
 * Central OpenAPI registry. Each module registers its routes and schemas here
 * (registry.registerPath / registry.register) next to its route definitions.
 */
export const registry = new OpenAPIRegistry();
registry.registerComponent('securitySchemes', 'bearerAuth', {
    type: 'http',
    scheme: 'bearer',
    bearerFormat: 'JWT',
    description: 'Access token from /api/v1/auth/customer/otp/verify or /api/v1/auth/staff/login',
});
export const ErrorResponse = registry.register('ErrorResponse', z.object({
    success: z.literal(false),
    error: z.object({
        code: z.string().openapi({ example: 'VALIDATION_FAILED' }),
        message: z.string(),
        details: z.unknown().optional(),
        requestId: z.string().optional(),
    }),
}));
registry.registerPath({
    method: 'get',
    path: '/health',
    tags: ['System'],
    summary: 'Liveness check (no database access)',
    responses: {
        200: {
            description: 'Process is running',
            content: { 'application/json': { schema: z.object({ status: z.literal('ok'), uptimeSeconds: z.number() }) } },
        },
    },
});
registry.registerPath({
    method: 'get',
    path: '/ready',
    tags: ['System'],
    summary: 'Readiness check (database reachable)',
    responses: {
        200: { description: 'Ready to serve traffic' },
        503: { description: 'Database not reachable' },
    },
});
export function buildOpenApiDocument() {
    return new OpenApiGeneratorV31(registry.definitions).generateDocument({
        openapi: '3.1.0',
        info: { title: 'Chakra Lottery API', version: '1.0.0', description: 'REST API for the Chakra Lottery apps.' },
        servers: [{ url: env.APP_PUBLIC_URL }],
    });
}
//# sourceMappingURL=openapi.js.map