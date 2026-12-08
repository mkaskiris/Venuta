CREATE TABLE "payment" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"order_id" text NOT NULL,
	"provider" text NOT NULL,
	"provider_account_id" text NOT NULL,
	"provider_checkout_id" text,
	"provider_payment_id" text,
	"provider_invoice_id" text,
	"amount_cents" bigint NOT NULL,
	"currency" varchar(3) NOT NULL,
	"status" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_order_id_unique" UNIQUE("order_id"),
	CONSTRAINT "payment_provider_checkout_id_unique" UNIQUE("provider","provider_checkout_id"),
	CONSTRAINT "payment_provider_payment_id_unique" UNIQUE("provider","provider_payment_id"),
	CONSTRAINT "payment_provider_invoice_id_unique" UNIQUE("provider","provider_invoice_id"),
	CONSTRAINT "payment_provider" CHECK ("payment"."provider" in ('stripe')),
	CONSTRAINT "payment_amount_cents" CHECK ("payment"."amount_cents" > 0),
	CONSTRAINT "payment_status" CHECK ("payment"."status" in ('pending', 'succeeded', 'cancelled'))
);
--> statement-breakpoint
ALTER TABLE "order" ADD CONSTRAINT "order_org_id_id_unique" UNIQUE("org_id","id");--> statement-breakpoint
ALTER TABLE "payment" ADD CONSTRAINT "payment_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment" ADD CONSTRAINT "payment_org_id_order_id_order_org_id_id_fk" FOREIGN KEY ("org_id","order_id") REFERENCES "public"."order"("org_id","id") ON DELETE cascade ON UPDATE no action;