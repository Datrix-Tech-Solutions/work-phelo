#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const {mkdtempSync, mkdirSync, writeFileSync, rmSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join} = require('node:path');
const {assertAutoMigrationSql} = require('../.github/scripts/dev-erp-migrations.cjs');
const root = mkdtempSync(join(tmpdir(), 'erp-auto-policy-'));
try {
  const name = '20261217100000_policy_test';
  const dir = join(root, 'prisma/migrations', name);
  mkdirSync(dir, {recursive: true});
  const tests = [
    ['CREATE TABLE "hr"."Example" ("id" TEXT NOT NULL);', true],
    ['CREATE UNIQUE INDEX "example_key" ON "hr"."Example"("id");', true],
    ['ALTER TABLE "hr"."Example" ADD COLUMN "note" TEXT;', true],
    ['ALTER TABLE "hr"."Example" ADD CONSTRAINT "fkey" FOREIGN KEY ("x") REFERENCES "hr"."Parent"("id") ON DELETE CASCADE;', true],
    [`ALTER TYPE "hr"."Status" ADD VALUE 'NEW';`, true],
    ['CREATE TABLE "hr"."Copied" AS SELECT * FROM "hr"."Employee";', false],
    ['DROP TABLE "hr"."Employee";', false],
    ['ALTER TABLE "hr"."Employee" DROP COLUMN "email";', false],
    ['ALTER TABLE "hr"."Employee" ALTER COLUMN "age" SET NOT NULL;', false],
    ['UPDATE "hr"."Employee" SET "email" = NULL;', false],
    ['CREATE OR REPLACE FUNCTION dangerous() RETURNS VOID AS $$ BEGIN END; $$ LANGUAGE plpgsql;', false],
    ['DO $$ BEGIN DELETE FROM "hr"."Employee"; END $$;', false],
    ['ALTER TABLE "hr"."Employee" RENAME TO "OldEmployee";', false],
    ['ALTER TABLE "hr"."Employee" ADD COLUMN "x" TEXT; DROP TABLE "hr"."Employee";', false],
    ['CREATE TABLE "hr"."Example" ("id" TEXT NOT NULL)', false],
    ['CREATE TABLE "hr"."Example" ("id" TEXT NOT NULL); -- hidden inline comment', false],
  ];
  for (const [sql, safe] of tests) {
    writeFileSync(join(dir, 'migration.sql'), '-- Prisma migration\n' + sql + '\n');
    if (safe) assert.doesNotThrow(() => assertAutoMigrationSql(root, [{name}], 1), sql);
    else assert.throws(() => assertAutoMigrationSql(root, [{name}], 1), /auto-migration-requires-review/, sql);
  }
  assert.doesNotThrow(() => assertAutoMigrationSql(root, [{name}], 0));
  console.log('DEV auto migration SQL policy: 17 checks passed');
} finally { rmSync(root, {recursive:true, force:true}); }
