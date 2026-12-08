CREATE TYPE "public"."cat_status" AS ENUM('in_progress', 'completed', 'abandoned');--> statement-breakpoint
CREATE TYPE "public"."share_type" AS ENUM('subject', 'deck');--> statement-breakpoint
CREATE TYPE "public"."sso_preset" AS ENUM('oidc_generic', 'keycloak', 'microsoft_entra', 'okta', 'auth0', 'authentik', 'casdoor');--> statement-breakpoint
CREATE TABLE "cat_responses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"concept_node_id" uuid NOT NULL,
	"source_practice_item_id" uuid,
	"order_index" integer NOT NULL,
	"question_type" "practice_item_type" NOT NULL,
	"difficulty_b" real DEFAULT 0 NOT NULL,
	"discrimination_a" real DEFAULT 1.2 NOT NULL,
	"prompt_data" jsonb NOT NULL,
	"rubric" jsonb,
	"user_answer" jsonb,
	"is_correct" boolean,
	"score_ratio" real,
	"ai_feedback" jsonb,
	"theta_before" real,
	"theta_after" real,
	"se_after" real,
	"answered_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cat_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"subject_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"title" text NOT NULL,
	"status" "cat_status" DEFAULT 'in_progress' NOT NULL,
	"min_questions" integer DEFAULT 6 NOT NULL,
	"max_questions" integer DEFAULT 12 NOT NULL,
	"se_threshold" real DEFAULT 0.38 NOT NULL,
	"theta" real DEFAULT 0 NOT NULL,
	"standard_error" real DEFAULT 1 NOT NULL,
	"ability_score" real DEFAULT 50 NOT NULL,
	"theta_history" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"summary_report" jsonb,
	"feedback_synced_at" timestamp with time zone,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "shared_packages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"subject_id" uuid,
	"owner_user_id" text NOT NULL,
	"share_type" "share_type" DEFAULT 'subject' NOT NULL,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"category" text DEFAULT 'General' NOT NULL,
	"tags" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"language" "locale" DEFAULT 'zh-CN' NOT NULL,
	"author_name" text DEFAULT 'Evalia Learner' NOT NULL,
	"include_lessons" boolean DEFAULT true NOT NULL,
	"include_practice" boolean DEFAULT true NOT NULL,
	"is_public" boolean DEFAULT true NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"snapshot" jsonb NOT NULL,
	"view_count" integer DEFAULT 0 NOT NULL,
	"clone_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shared_packages_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "sso_providers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider_id" text NOT NULL,
	"name" text NOT NULL,
	"preset" "sso_preset" DEFAULT 'oidc_generic' NOT NULL,
	"issuer_url" text NOT NULL,
	"discovery_url" text NOT NULL,
	"client_id" text NOT NULL,
	"client_secret_encrypted" text,
	"scopes" text DEFAULT 'openid profile email' NOT NULL,
	"allowed_domains" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"pkce" boolean DEFAULT true NOT NULL,
	"auto_provision" boolean DEFAULT true NOT NULL,
	"is_enabled" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sso_providers_provider_id_unique" UNIQUE("provider_id")
);
--> statement-breakpoint
ALTER TABLE "practice_reviews" ADD COLUMN "client_review_id" text;--> statement-breakpoint
ALTER TABLE "cat_responses" ADD CONSTRAINT "cat_responses_session_id_cat_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."cat_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cat_responses" ADD CONSTRAINT "cat_responses_concept_node_id_concept_nodes_id_fk" FOREIGN KEY ("concept_node_id") REFERENCES "public"."concept_nodes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cat_responses" ADD CONSTRAINT "cat_responses_source_practice_item_id_practice_items_id_fk" FOREIGN KEY ("source_practice_item_id") REFERENCES "public"."practice_items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cat_sessions" ADD CONSTRAINT "cat_sessions_subject_id_subjects_id_fk" FOREIGN KEY ("subject_id") REFERENCES "public"."subjects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cat_sessions" ADD CONSTRAINT "cat_sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shared_packages" ADD CONSTRAINT "shared_packages_subject_id_subjects_id_fk" FOREIGN KEY ("subject_id") REFERENCES "public"."subjects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shared_packages" ADD CONSTRAINT "shared_packages_owner_user_id_users_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cat_responses_session_order_idx" ON "cat_responses" USING btree ("session_id","order_index");--> statement-breakpoint
CREATE INDEX "cat_responses_concept_idx" ON "cat_responses" USING btree ("concept_node_id");--> statement-breakpoint
CREATE INDEX "cat_sessions_user_idx" ON "cat_sessions" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "cat_sessions_subject_idx" ON "cat_sessions" USING btree ("subject_id");--> statement-breakpoint
CREATE INDEX "shared_packages_owner_idx" ON "shared_packages" USING btree ("owner_user_id");--> statement-breakpoint
CREATE INDEX "shared_packages_public_idx" ON "shared_packages" USING btree ("is_public","is_active","created_at");--> statement-breakpoint
CREATE INDEX "sso_providers_enabled_idx" ON "sso_providers" USING btree ("is_enabled");--> statement-breakpoint
CREATE UNIQUE INDEX "practice_reviews_user_client_uidx" ON "practice_reviews" USING btree ("user_id","client_review_id");