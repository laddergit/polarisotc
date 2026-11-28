ALTER TABLE deals ADD COLUMN payment_chain TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE deals ADD COLUMN payment_amount REAL NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE deals ADD COLUMN fee_percent REAL NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE deals ADD COLUMN fee_amount REAL NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE deals ADD COLUMN total_amount REAL NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE deals ADD COLUMN payer_wallet TEXT NOT NULL DEFAULT '';
