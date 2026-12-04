import { pgTable, serial, integer, text, doublePrecision, boolean, timestamp } from "drizzle-orm/pg-core";
import { companiesTable } from "./companies";
import { customersTable } from "./customers";

export const worksitesTable = pgTable("worksites", {
  id: serial("id").primaryKey(),
  companyId: integer("company_id").notNull().references(() => companiesTable.id, { onDelete: "cascade" }),
  customerId: integer("customer_id").references(() => customersTable.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  address: text("address"),
  latitude: doublePrecision("latitude"),
  longitude: doublePrecision("longitude"),
  radius: integer("radius").notNull().default(100),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type WorksiteRecord = typeof worksitesTable.$inferSelect;
