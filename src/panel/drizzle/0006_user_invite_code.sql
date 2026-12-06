ALTER TABLE "users" ADD COLUMN "invite_code" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "invited_by_id" uuid;--> statement-breakpoint
-- 历史账号回填邀请码：随机 10 位、去掉易混淆字符的大写码（字符集与 lib/invite/code.ts 一致）
CREATE FUNCTION sparrow_gen_invite_code() RETURNS text AS $$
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
UPDATE "users" SET "invite_code" = sparrow_gen_invite_code() WHERE "invite_code" IS NULL;
--> statement-breakpoint
ALTER TABLE "users" ALTER COLUMN "invite_code" SET NOT NULL;
--> statement-breakpoint
DROP FUNCTION sparrow_gen_invite_code();
--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_invited_by_id_users_id_fk" FOREIGN KEY ("invited_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "users_invite_code_idx" ON "users" USING btree ("invite_code");--> statement-breakpoint
CREATE INDEX "users_invited_by_idx" ON "users" USING btree ("invited_by_id");
