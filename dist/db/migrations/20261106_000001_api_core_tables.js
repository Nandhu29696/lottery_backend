/**
 * Node-owned tables (plan §2.4). Only `api_*` tables may ever be created or
 * altered by migrations — legacy tables are never touched (enforced by a test).
 */
export async function up(knex) {
    const utf8 = (table) => {
        table.engine('InnoDB');
        table.charset('utf8mb4');
        table.collate('utf8mb4_general_ci');
    };
    await knex.schema.createTable('api_otp_codes', (t) => {
        utf8(t);
        t.bigIncrements('id');
        t.string('mobile', 15).notNullable();
        t.string('purpose', 20).notNullable(); // login | signup
        t.string('code_hash', 100).notNullable();
        t.integer('attempts').unsigned().notNullable().defaultTo(0);
        t.integer('max_attempts').unsigned().notNullable().defaultTo(5);
        t.dateTime('expires_at').notNullable();
        t.dateTime('consumed_at').nullable();
        t.string('ip', 45).nullable();
        t.dateTime('created_at').notNullable().defaultTo(knex.fn.now());
        t.index(['mobile', 'purpose', 'created_at'], 'idx_api_otp_mobile');
    });
    await knex.schema.createTable('api_refresh_tokens', (t) => {
        utf8(t);
        t.bigIncrements('id');
        t.string('token_hash', 64).notNullable().unique('uq_api_refresh_token_hash');
        t.string('subject_type', 20).notNullable(); // customer | agent | admin
        t.string('subject_id', 20).notNullable();
        t.string('device_id', 100).nullable();
        t.string('user_agent', 255).nullable();
        t.string('ip', 45).nullable();
        t.dateTime('expires_at').notNullable();
        t.dateTime('revoked_at').nullable();
        t.bigInteger('replaced_by').unsigned().nullable();
        t.dateTime('created_at').notNullable().defaultTo(knex.fn.now());
        t.index(['subject_type', 'subject_id'], 'idx_api_refresh_subject');
    });
    await knex.schema.createTable('api_idempotency_keys', (t) => {
        utf8(t);
        t.bigIncrements('id');
        t.string('idem_key', 100).notNullable();
        t.string('subject_type', 20).notNullable();
        t.string('subject_id', 20).notNullable();
        t.string('endpoint', 100).notNullable();
        t.string('request_hash', 64).notNullable();
        t.string('status', 20).notNullable().defaultTo('processing'); // processing | completed
        t.integer('response_status').nullable();
        t.specificType('response_body', 'mediumtext').nullable();
        t.dateTime('created_at').notNullable().defaultTo(knex.fn.now());
        t.dateTime('expires_at').notNullable();
        t.unique(['subject_type', 'subject_id', 'endpoint', 'idem_key'], { indexName: 'uq_api_idem' });
        t.index(['expires_at'], 'idx_api_idem_expires');
    });
    await knex.schema.createTable('api_audit_log', (t) => {
        utf8(t);
        t.bigIncrements('id');
        t.string('actor_type', 20).notNullable();
        t.string('actor_id', 20).nullable();
        t.string('action', 100).notNullable();
        t.string('entity_type', 50).nullable();
        t.string('entity_id', 50).nullable();
        t.json('before_json').nullable();
        t.json('after_json').nullable();
        t.string('request_id', 64).nullable();
        t.string('ip', 45).nullable();
        t.dateTime('created_at').notNullable().defaultTo(knex.fn.now());
        t.index(['entity_type', 'entity_id'], 'idx_api_audit_entity');
        t.index(['actor_type', 'actor_id'], 'idx_api_audit_actor');
        t.index(['created_at'], 'idx_api_audit_created');
    });
    await knex.schema.createTable('api_job_runs', (t) => {
        utf8(t);
        t.bigIncrements('id');
        t.string('job_name', 100).notNullable();
        t.string('run_key', 50).notNullable(); // e.g. the IST date the run is for
        t.string('status', 20).notNullable(); // running | succeeded | failed
        t.dateTime('started_at').notNullable().defaultTo(knex.fn.now());
        t.dateTime('finished_at').nullable();
        t.json('details').nullable();
        t.text('error').nullable();
        t.unique(['job_name', 'run_key'], { indexName: 'uq_api_job_run' });
    });
}
export async function down(knex) {
    await knex.schema.dropTableIfExists('api_job_runs');
    await knex.schema.dropTableIfExists('api_audit_log');
    await knex.schema.dropTableIfExists('api_idempotency_keys');
    await knex.schema.dropTableIfExists('api_refresh_tokens');
    await knex.schema.dropTableIfExists('api_otp_codes');
}
//# sourceMappingURL=20261106_000001_api_core_tables.js.map