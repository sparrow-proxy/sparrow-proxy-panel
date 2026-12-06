-- 邀请码：每个账号一个（唯一），被邀请人记录邀请来源（invited_by_id）。
--
-- 幂等：之前的 0006 已经推送到 main，如果某个环境已经执行过它，这里的加列必须跳过；
-- 没执行过的环境则一次补齐列 + 回填 + 索引。
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "invite_code" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "invited_by_id" uuid;--> statement-breakpoint
-- 历史账号回填邀请码：随机 10 位、去掉易混淆字符的大写码（字符集与 lib/invite/code.ts 一致）
CREATE OR REPLACE FUNCTION sparrow_gen_invite_code() RETURNS text AS $$
DECLARE
  alphabet constant text := '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  result text := '';
  i int;
BEGIN
  FOR i IN 1..10 LOOP
    result := result || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
  END LOOP;
  RETURN result;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
-- 逐行回填并保证不撞唯一索引（撞了就换一个码）
DO $$
DECLARE
  target record;
  candidate text;
BEGIN
  FOR target IN SELECT id FROM "users" WHERE "invite_code" IS NULL LOOP
    LOOP
      candidate := sparrow_gen_invite_code();
      EXIT WHEN NOT EXISTS (SELECT 1 FROM "users" WHERE "invite_code" = candidate);
    END LOOP;
    UPDATE "users" SET "invite_code" = candidate WHERE id = target.id;
  END LOOP;
END;
$$;
--> statement-breakpoint
ALTER TABLE "users" ALTER COLUMN "invite_code" SET NOT NULL;
--> statement-breakpoint
DROP FUNCTION sparrow_gen_invite_code();
--> statement-breakpoint
DO $$
BEGIN
  ALTER TABLE "users" ADD CONSTRAINT "users_invited_by_id_users_id_fk"
    FOREIGN KEY ("invited_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END;
$$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "users_invite_code_idx" ON "users" USING btree ("invite_code");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "users_invited_by_idx" ON "users" USING btree ("invited_by_id");
