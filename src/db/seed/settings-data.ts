// The store's details as confirmed by the owner (from its own delivery note and company
// profile). Used as the starting row of `store_settings`; edited later in the app.
export const DEFAULT_STORE_SETTINGS = {
  companyNameJa: "株式会社 プラトーン・アジアンフード",
  companyNameEn: "Plathong Asian Food Co.,Ltd.",
  postalCode: "290-0051",
  addressJa: "千葉県市原市君塚2-13-11 パールグレイ1階",
  addressEn: "Chiba-ken, Ichihara-shi, Kimizuka 2-13-11, Parugurei 1F",
  phone: "0436-23-1542",
  email: "plathongstore@gmail.com",
  tNumber: "T9040001055774",
} as const;
