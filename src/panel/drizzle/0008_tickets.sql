CREATE TYPE "public"."ticket_author_type" AS ENUM('user', 'admin', 'system');--> statement-breakpoint
CREATE TYPE "public"."ticket_status" AS ENUM('open', 'pending', 'resolved', 'closed');--> statement-breakpoint
CREATE TABLE "ticket_categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"key" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"assignee_id" uuid,
	"is_fallback" boolean DEFAULT false NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ticket_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"ticket_id" uuid NOT NULL,
	"author_type" "ticket_author_type" NOT NULL,
	"author_id" uuid,
	"author_name" text,
	"content" text NOT NULL,
	"internal" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tickets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"ticket_no" text NOT NULL,
	"user_id" uuid NOT NULL,
	"category_id" uuid,
	"subject" text NOT NULL,
	"status" "ticket_status" DEFAULT 'open' NOT NULL,
	"assignee_id" uuid,
	"last_message_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ticket_categories" ADD CONSTRAINT "ticket_categories_assignee_id_users_id_fk" FOREIGN KEY ("assignee_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_messages" ADD CONSTRAINT "ticket_messages_ticket_id_tickets_id_fk" FOREIGN KEY ("ticket_id") REFERENCES "public"."tickets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_messages" ADD CONSTRAINT "ticket_messages_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_category_id_ticket_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."ticket_categories"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_assignee_id_users_id_fk" FOREIGN KEY ("assignee_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ticket_categories_key_idx" ON "ticket_categories" USING btree ("key");--> statement-breakpoint
CREATE UNIQUE INDEX "ticket_categories_fallback_idx" ON "ticket_categories" USING btree ("is_fallback") WHERE "ticket_categories"."is_fallback" = true;--> statement-breakpoint
CREATE INDEX "ticket_categories_sort_idx" ON "ticket_categories" USING btree ("sort");--> statement-breakpoint
CREATE INDEX "ticket_messages_ticket_idx" ON "ticket_messages" USING btree ("ticket_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "tickets_ticket_no_idx" ON "tickets" USING btree ("ticket_no");--> statement-breakpoint
CREATE INDEX "tickets_user_idx" ON "tickets" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "tickets_status_idx" ON "tickets" USING btree ("status");--> statement-breakpoint
CREATE INDEX "tickets_assignee_idx" ON "tickets" USING btree ("assignee_id");--> statement-breakpoint
CREATE INDEX "tickets_last_message_idx" ON "tickets" USING btree ("last_message_at");
--> statement-breakpoint
-- 默认工单类别：最后一个是「我也不确定是什么问题」的兜底类别（唯一）
INSERT INTO "ticket_categories" ("key", "name", "description", "is_fallback", "sort") VALUES
  ('account', '账号与登录', '登录失败、改密、邮箱验证、账号状态', false, 10),
  ('billing', '套餐与订单', '购买、支付、退款、续费、优惠券', false, 20),
  ('subscription', '订阅与客户端', '订阅链接、导入失败、客户端不兼容', false, 30),
  ('node', '节点与线路', '节点连不上、速度慢、线路变更、延迟高', false, 40),
  ('other', '我也不确定是什么问题', '不确定属于哪一类时选这里，我们会分派给对应处理人', true, 999)
ON CONFLICT ("key") DO NOTHING;
--> statement-breakpoint
-- 已有环境的 admin 角色补上工单权限点（新建环境由 seed / setup 直接写入）
UPDATE "roles" SET "permissions" = array_append("permissions", 'admin:ticket:read')
  WHERE "code" = 'admin' AND NOT ('admin:ticket:read' = ANY("permissions"));
--> statement-breakpoint
UPDATE "roles" SET "permissions" = array_append("permissions", 'admin:ticket:write')
  WHERE "code" = 'admin' AND NOT ('admin:ticket:write' = ANY("permissions"));
