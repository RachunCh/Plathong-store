// Default consumption tax rates. Seeded once; rates edited in the app are not
// overwritten because the seed leaves existing rates alone.
export const DEFAULT_TAX_RATES = [
  {
    ratePercentage: "10.00",
    nameTh: "ภาษีมาตรฐาน 10%",
    nameJa: "標準税率 10%",
    isDefault: false,
  },
  {
    ratePercentage: "8.00",
    nameTh: "ภาษีลดหย่อน 8% (อาหาร/เครื่องดื่ม)",
    nameJa: "軽減税率 8%（飲食料品）",
    // The store mainly sells food and drink, so new products start at 8%.
    isDefault: true,
  },
] as const;

// The pack names a new database starts with (migration 0019 writes the same list). The Pack
// Names screen is where they are changed; tests use this list after emptying the tables.
export const DEFAULT_PACK_NAMES = [
  { nameTh: "แพ็ค", nameJa: "パック" },
  { nameTh: "กล่อง", nameJa: "箱" },
  { nameTh: "ถุง", nameJa: "袋" },
  { nameTh: "โหล", nameJa: "ダース" },
  { nameTh: "ลัง", nameJa: "ケース" },
  { nameTh: "ชุด", nameJa: "セット" },
] as const;
