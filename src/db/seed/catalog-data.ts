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
