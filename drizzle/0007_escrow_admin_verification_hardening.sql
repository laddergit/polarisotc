ALTER TABLE listings ADD COLUMN seller_user_id INTEGER;
--> statement-breakpoint
ALTER TABLE offers ADD COLUMN buyer_user_id INTEGER;
--> statement-breakpoint
ALTER TABLE deals ADD COLUMN buyer_user_id INTEGER;
--> statement-breakpoint
ALTER TABLE deals ADD COLUMN seller_user_id INTEGER;
--> statement-breakpoint
ALTER TABLE deals ADD COLUMN payment_state TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE deals ADD COLUMN payment_confirmations INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE deals ADD COLUMN payment_verified_by TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE deals ADD COLUMN payment_admin_note TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE deals ADD COLUMN collateral_state TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE deals ADD COLUMN collateral_confirmations INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE deals ADD COLUMN collateral_verified_by TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE deals ADD COLUMN collateral_admin_note TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE deals ADD COLUMN rejected_txs TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE deals ADD COLUMN token_contract TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE deals ADD COLUMN tge_evidence TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE deals ADD COLUMN buyer_receive_wallet TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE deals ADD COLUMN delivery_deadline TEXT NOT NULL DEFAULT '';
