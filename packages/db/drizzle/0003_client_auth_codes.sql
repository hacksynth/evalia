CREATE TYPE "public"."client_auth_code_kind" AS ENUM('oauth_handoff', 'qr_pairing');--> statement-breakpoint
CREATE TABLE "client_auth_codes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code_hash" text NOT NULL,
	"kind" "client_auth_code_kind" NOT NULL,
	"user_id" text NOT NULL,
	"code_challenge" text,
	"device_label" text,
	"expires_at" timestamp with time zone NOT NULL,
	"consumed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "client_auth_codes_code_hash_unique" UNIQUE("code_hash")
);
--> statement-breakpoint
ALTER TABLE "client_auth_codes" ADD CONSTRAINT "client_auth_codes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "client_auth_codes_user_idx" ON "client_auth_codes" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "client_auth_codes_expires_idx" ON "client_auth_codes" USING btree ("expires_at");