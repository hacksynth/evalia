CREATE TABLE "background_job_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"job_id" uuid NOT NULL,
	"level" text DEFAULT 'info' NOT NULL,
	"message" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "background_job_logs" ADD CONSTRAINT "background_job_logs_job_id_background_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."background_jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "background_job_logs_job_idx" ON "background_job_logs" USING btree ("job_id","created_at");--> statement-breakpoint
CREATE INDEX "background_jobs_user_created_idx" ON "background_jobs" USING btree ("user_id","created_at");