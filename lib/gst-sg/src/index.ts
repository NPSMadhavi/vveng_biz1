export * from "./types";
export * from "./tax-codes";
export * from "./input-tax";
export * from "./classify";
export * from "./f5";
export * from "./f5-ledger-rules";

export const GST_CATEGORY_OPTIONS = [
  { value: "goods_general", label: "General goods / trading inventory" },
  { value: "goods_food_beverage", label: "Food & beverages" },
  { value: "goods_construction", label: "Construction materials" },
  { value: "goods_export", label: "Export of goods" },
  { value: "services_local", label: "Local services" },
  { value: "services_it_software", label: "IT / software services" },
  { value: "services_professional", label: "Professional / consulting services" },
  { value: "services_marketing", label: "Marketing / advertising" },
  { value: "services_rental_commercial", label: "Commercial property rental" },
  { value: "services_rental_residential", label: "Residential property rental" },
  { value: "services_financial", label: "Financial services" },
  { value: "services_international", label: "International services" },
  { value: "services_imported", label: "Imported services" },
  { value: "interest_loan", label: "Interest from loans" },
  { value: "securities_shares", label: "Securities / shares" },
  { value: "investment_precious_metals", label: "Investment precious metals" },
  { value: "private_personal", label: "Private / personal" },
  { value: "motor_car_private", label: "Private motor car" },
  { value: "club_subscription", label: "Club subscription" },
  { value: "medical", label: "Medical expenses" },
  { value: "entertainment", label: "Entertainment" },
  { value: "domestic_accommodation", label: "Domestic accommodation" },
  { value: "import_goods", label: "Import of goods" },
  { value: "import_lvg", label: "Imported low-value goods" },
  { value: "marketplace", label: "Marketplace supply" },
  { value: "other", label: "Other / unspecified" },
] as const;
