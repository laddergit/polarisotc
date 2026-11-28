ALTER TABLE listings ADD COLUMN token_symbol TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE listings ADD COLUMN est_tge TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE listings ADD COLUMN collateral_amount REAL NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE listings ADD COLUMN collateral_currency TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE deals ADD COLUMN collateral_amount REAL NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE deals ADD COLUMN collateral_currency TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE deals ADD COLUMN collateral_tx TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE deals ADD COLUMN tge_date TEXT NOT NULL DEFAULT '';
