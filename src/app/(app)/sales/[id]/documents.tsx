import { CARRIER_NAMES, PARCEL_NAMES, groupParcels } from "@/server/sales/delivery";
import type { ReceiptData } from "@/server/sales/receipt";
import { formatQuantity, formatTokyoDateTime, taxSummary, yen } from "@/lib/receipt";

// The printed papers are for the customer, so their labels are Japanese (Thai names of the
// products are shown under the Japanese ones).

const REDUCED_RATE = 8;
const isReduced = (rate: string) => Number(rate) === REDUCED_RATE;

const PAYMENT: Record<ReceiptData["paymentMethod"], string> = {
  cash: "現金",
  bank_transfer: "銀行振込",
  cod: "代金引換",
};
// The A4 delivery note adds the Thai wording for the customer.
const PAYMENT_THAI: Record<ReceiptData["paymentMethod"], string> = {
  cash: "ชำระเงินสด",
  bank_transfer: "ชำระโดยการโอนเงิน",
  cod: "ชำระเงินสดปลายทาง",
};

function StoreHeader({ store, align }: { store: ReceiptData["store"]; align: "center" | "left" }) {
  if (!store) return null;
  return (
    <div className={align === "center" ? "text-center" : ""} data-testid="store-header">
      <p className="text-base font-bold">{store.companyNameJa}</p>
      <p className="text-xs">〒{store.postalCode} {store.addressJa}</p>
      <p className="text-xs">TEL {store.phone}</p>
      {store.tNumber ? <p className="text-xs" data-testid="t-number">登録番号 {store.tNumber}</p> : null}
    </div>
  );
}

type Money = (value: number) => string;

// Amounts without the ¥ sign, as the A4 delivery note prints them.
const plainAmount: Money = (value) => value.toLocaleString("ja-JP");
// The delivery note puts 円 after the figures of its total and summary; the lines stay plain numbers.
const yenAfter: Money = (value) => `${value.toLocaleString("ja-JP")}円`;

function Totals({ sale, money = yen }: { sale: ReceiptData; money?: Money }) {
  const summary = taxSummary(sale.taxLines);
  return (
    <div className="space-y-1 text-sm">
      {sale.discountAmount > 0 ? (
        <>
          <Row label="小計" value={money(sale.subtotal)} />
          {sale.discounts.length > 0 ? (
            // One line per tax rate that was discounted (an older sale has one discount on the whole receipt).
            sale.discounts.map((entry) => (
              <Row
                key={entry.ratePercentage}
                label={`値引き（${Number(entry.ratePercentage)}%対象${entry.type === "percent" ? ` ${entry.value}%引` : ""}）`}
                value={`-${money(entry.amount)}`}
                testId={`discount-${Number(entry.ratePercentage)}`}
              />
            ))
          ) : (
            <Row
              label={sale.discountType === "percent" ? `値引き (${sale.discountValue}%)` : "値引き"}
              value={`-${money(sale.discountAmount)}`}
            />
          )}
        </>
      ) : null}
      <Row label="合計 (税込)" value={money(sale.total)} strong testId="total" />
      {summary.map((row) => (
        <div key={row.rate} className="text-xs text-black" data-testid={`tax-${row.rate}`}>
          <Row label={`${Number(row.rate) === 8 ? "軽減税率" : ""}${row.rate}%対象（税抜）`} value={money(row.excl)} />
          <Row label={`消費税（${row.rate}%）`} value={money(row.tax)} />
        </div>
      ))}
      {summary.length > 0 ? (
        <div className="text-xs text-black" data-testid="tax-total">
          <Row label="消費税計" value={money(summary.reduce((sum, row) => sum + row.tax, 0))} />
        </div>
      ) : null}
    </div>
  );
}

function Row({ label, value, strong, testId }: { label: string; value: string; strong?: boolean; testId?: string }) {
  return (
    <div className={`flex justify-between gap-3 ${strong ? "text-base font-bold" : ""}`}>
      <span>{label}</span>
      <span className="tabular-nums" data-testid={testId}>{value}</span>
    </div>
  );
}

// `hideCashMethod`: the till slip leaves out the "お支払い 現金" line (the amount received and the change already say it).
// `thai`: also the Thai words, for the A4 delivery note ("お支払い การชำระเงิน", and under the method how it is paid).
function Payment({ sale, money = yen, hideCashMethod = false, thai = false }: { sale: ReceiptData; money?: Money; hideCashMethod?: boolean; thai?: boolean }) {
  return (
    <div className="space-y-1 text-sm" data-testid="payment">
      {hideCashMethod && sale.paymentMethod === "cash" ? null : <Row label={thai ? "お支払い　การชำระเงิน" : "お支払い"} value={PAYMENT[sale.paymentMethod]} />}
      {thai ? <p className="text-right" data-testid="payment-thai">{PAYMENT_THAI[sale.paymentMethod]}</p> : null}
      {sale.paymentMethod === "cash" && sale.cashReceived !== null && sale.changeGiven !== null ? (
        <>
          <Row label="お預り" value={money(sale.cashReceived)} />
          <Row label="お釣り" value={money(sale.changeGiven)} />
        </>
      ) : null}
      {sale.paymentMethod === "cod" ? <Row label="合計 (税込)" value={money(sale.total)} strong /> : null}
    </div>
  );
}

// "訂正済み" under the number of an order whose items were changed after it was made (cash on delivery).
function RevisedNote({ sale }: { sale: ReceiptData }) {
  if (sale.revision === 0 || !sale.revisedAt) return null;
  return (
    <p className="text-xs font-semibold" data-testid="revised-note">
      訂正済み（第{sale.revision}回 {formatTokyoDateTime(sale.revisedAt)}）
    </p>
  );
}

function CancelledBanner() {
  return (
    <p role="status" className="rounded border-2 border-black px-2 py-1 text-center text-sm font-bold text-black">
      取消済み (Cancelled)
    </p>
  );
}

const reducedNote = "※印は軽減税率(8%)対象商品です";

const FREE_REASON_JA = { gift: "景品・ギフト", manufacturer: "メーカー提供", other: "その他" } as const;

// "無償提供: ギフト", printed under the totals of a sale that gave something away. The note that goes with it
// is for the staff: it is shown on the order page on screen only, never on the paper.
function FreeNote({ sale }: { sale: ReceiptData }) {
  if (!sale.free) return null;
  return (
    <p className="text-xs" data-testid="free-note">
      無償提供: {FREE_REASON_JA[sale.free.reason]}
    </p>
  );
}

// "箱 (10)" or "袋 (0.25 kg)": the pack's name and what is in it.
const packText = (pack: NonNullable<ReceiptData["items"][number]["pack"]>) => `${pack.nameJa} (${formatQuantity(pack.contents)}${pack.inKg ? " kg" : ""})`;

type SaleItem = ReceiptData["items"][number];

// What the bills list: a product is a line of its own, but the products of a set (their lines are next to each
// other) are hidden and the whole set is ONE line with the set's name, how many were bought and their total.
type BillLine =
  | { kind: "item"; item: SaleItem; key: string }
  | { kind: "set"; set: NonNullable<SaleItem["set"]>; total: number; reduced: boolean; key: string };

function billLines(items: SaleItem[]): BillLine[] {
  const lines: BillLine[] = [];
  for (const item of items) {
    const last = lines[lines.length - 1];
    if (item.set === null) {
      lines.push({ kind: "item", item, key: item.id });
    } else if (last?.kind === "set" && last.set.nameJa === item.set.nameJa && last.set.count === item.set.count) {
      last.total += item.lineTotal;
      last.reduced ||= isReduced(item.ratePercentage);
    } else {
      lines.push({ kind: "set", set: item.set, total: item.lineTotal, reduced: isReduced(item.ratePercentage), key: `${item.id}-set` });
    }
  }
  return lines;
}

// One set is sold at this price (the total of its products for one set); null if it doesn't divide evenly.
const setUnitPrice = (line: Extract<BillLine, { kind: "set" }>) => (line.total % line.set.count === 0 ? line.total / line.set.count : null);

// "セット: 麺セット × 2" and the Thai name under it.
function SetTitle({ set }: { set: NonNullable<SaleItem["set"]> }) {
  return (
    <>
      セット: {set.nameJa} × {set.count}
      <span className="block text-xs font-normal text-black">เซ็ต: {set.nameTh}</span>
    </>
  );
}

const CIRCLED = ["①", "②", "③"];

// The shipping information of a home delivery: the parcels grouped by type (freeze, cool, normal), each group
// listing its fees with a count, a unit price and an amount. A cool or freeze parcel has an "option" (its
// additional fee) and its delivery fee; a normal parcel only its delivery fee. Parcels of one type with the same
// fees are one row with a count.
function ParcelRows({ parcels, money, compact }: { parcels: ReceiptData["parcels"]; money: Money; compact?: boolean }) {
  if (parcels.length === 0) return null;
  const groups = groupParcels(parcels);
  const cell = compact ? "py-0.5" : "py-1";
  // The rows under each group are smaller than the group's title.
  const small = compact ? "text-[10px] leading-tight" : "text-xs";
  const rowCell = `py-0.5 ${small}`;
  return (
    <div data-testid="parcels" className={compact ? "space-y-1 text-xs" : "space-y-1 text-sm"}>
      <p className="font-semibold" data-testid="parcel-total">配送情報　発送個数 {parcels.length}個</p>
      <table className="w-full border-collapse" data-testid="parcel-table">
        <tbody>
          {groups.map((group, groupIndex) => {
            const cold = group.kind !== "normal";
            return [
              <tr key={`${group.kind}-title`} data-testid={`parcel-group-${group.kind}`} className="border-t border-slate-500">
                <td colSpan={4} className={`${cell} font-semibold`}>{CIRCLED[groupIndex]} {PARCEL_NAMES[group.kind].ja}（{group.count}個）</td>
              </tr>,
              ...group.rows.flatMap((row, rowIndex) => {
                const number = group.rows.length > 1 ? ` ${rowIndex + 1}` : "";
                const rows = [];
                if (cold) {
                  rows.push(
                    <tr key={`${group.kind}-${rowIndex}-option`} data-testid="parcel-option">
                      <td className={`${rowCell} pl-4`}>クール料金{number}</td>
                      <td className={`${rowCell} text-right tabular-nums`}>{row.count}</td>
                      <td className={`${rowCell} text-right tabular-nums`}>{money(row.extraFee ?? 0)}</td>
                      <td className={`${rowCell} text-right tabular-nums`}>{money(row.count * (row.extraFee ?? 0))}</td>
                    </tr>,
                  );
                }
                rows.push(
                  <tr key={`${group.kind}-${rowIndex}-fee`} data-testid="parcel-fee" className={cold && rowIndex < group.rows.length - 1 ? "border-b border-slate-300" : ""}>
                    <td className={`${rowCell} pl-4`}>送料{cold ? "" : number}</td>
                    <td className={`${rowCell} text-right tabular-nums`}>{row.count}</td>
                    <td className={`${rowCell} text-right tabular-nums`}>{money(row.deliveryFee)}</td>
                    <td className={`${rowCell} text-right tabular-nums`}>{money(row.count * row.deliveryFee)}</td>
                  </tr>,
                );
                return rows;
              }),
            ];
          })}
        </tbody>
      </table>
    </div>
  );
}

// The narrow receipt (about 80 mm wide, like a till roll).
export function ReceiptView({ sale }: { sale: ReceiptData }) {
  const anyReduced = [...sale.items, ...sale.fees].some((line) => isReduced(line.ratePercentage));
  return (
    <article className="print-receipt mx-auto w-full max-w-[80mm] space-y-3 bg-white p-3 text-black shadow-sm print:p-0 print:shadow-none" data-testid="receipt">
      {sale.status === "cancelled" ? <CancelledBanner /> : null}
      <StoreHeader store={sale.store} align="center" />
      <div className="text-xs">
        <p>No. <span className="font-mono" data-testid="receipt-no">{sale.receiptNumber}</span></p>
        <p>{formatTokyoDateTime(sale.createdAt)}</p>
        <RevisedNote sale={sale} />
        {sale.customerName ? <p>お客様: {sale.customerName} 様</p> : null}
        {sale.delivery ? <p>配送: {CARRIER_NAMES[sale.delivery.carrier].ja}</p> : null}
      </div>

      <ul className="divide-y divide-dashed divide-slate-300 border-y border-dashed border-slate-400 text-sm" data-testid="receipt-lines">
        {billLines(sale.items).map((line, index) =>
          line.kind === "set" ? (
            <li key={line.key} className="py-1" data-testid="set-line">
              <p className="font-medium" data-testid="set-title">
                <span data-testid="line-no">{index + 1}.</span> {line.reduced ? "※" : ""}<SetTitle set={line.set} />
              </p>
              <div className="flex justify-between gap-2 text-xs">
                <span>{setUnitPrice(line) !== null ? `${line.set.count} × ${yen(setUnitPrice(line)!)}` : `${line.set.count}`}</span>
                <span className="tabular-nums text-sm">{yen(line.total)}</span>
              </div>
            </li>
          ) : (
            <li key={line.key} className="py-1">
              <p className="font-medium">
                <span data-testid="line-no">{index + 1}.</span> {isReduced(line.item.ratePercentage) ? "※" : ""}{line.item.nameJa}
                {line.item.free ? <span className="ml-1 rounded border border-slate-500 px-1 text-xs font-semibold">無償</span> : null}
              </p>
              <p className="text-xs text-black">{line.item.nameTh}</p>
              <div className="flex justify-between gap-2 text-xs">
                <span>
                  {formatQuantity(line.item.quantity)}{line.item.soldByWeight ? " kg" : ""}
                  {line.item.pack ? ` × ${packText(line.item.pack)}` : ""} × {yen(line.item.unitPrice)}{line.item.soldByWeight ? "/kg" : ""}
                </span>
                <span className="tabular-nums text-sm">{yen(line.item.lineTotal)}</span>
              </div>
            </li>
          ),
        )}
        {sale.fees.map((fee) => (
          <li key={fee.id} className="flex justify-between gap-2 py-1">
            <span>{isReduced(fee.ratePercentage) ? "※" : ""}{fee.nameJa}</span>
            <span className="tabular-nums">{yen(fee.amount)}</span>
          </li>
        ))}
      </ul>

      <ParcelRows parcels={sale.parcels} money={yen} compact />
      <Totals sale={sale} />
      <Payment sale={sale} hideCashMethod />
      <FreeNote sale={sale} />
      {anyReduced ? <p className="text-xs text-black">{reducedNote}</p> : null}
      <p className="text-center text-xs text-black">ありがとうございました</p>
    </article>
  );
}

// The A4 delivery note (納品書) that goes in the parcel.
export function DeliveryNoteView({ sale }: { sale: ReceiptData }) {
  const delivery = sale.delivery;
  const anyReduced = [...sale.items, ...sale.fees].some((line) => isReduced(line.ratePercentage));
  if (!delivery) return null;
  return (
    <article className="print-a4 mx-auto w-full max-w-[210mm] space-y-5 bg-white p-8 text-black shadow-sm print:max-w-none print:p-0 print:shadow-none" data-testid="delivery-note">
      {sale.status === "cancelled" ? <CancelledBanner /> : null}
      <h2 className="text-center text-2xl font-bold tracking-widest">納品書</h2>

      <div className="grid grid-cols-2 gap-6">
        <div className="space-y-1" data-testid="recipient">
          <p className="text-xs text-black">お届け先</p>
          <p className="text-lg font-bold">{delivery.name} 様</p>
          <p className="text-sm">〒{delivery.postalCode}</p>
          <p className="text-sm">{delivery.address}</p>
          {delivery.phone ? <p className="text-sm">TEL {delivery.phone}</p> : null}
        </div>
        <div className="space-y-1 text-right text-sm">
          <p>No. <span className="font-mono" data-testid="receipt-no">{sale.receiptNumber}</span></p>
          <p>{formatTokyoDateTime(sale.createdAt)}</p>
          <RevisedNote sale={sale} />
          <div className="pt-2">
            <StoreHeader store={sale.store} align="left" />
          </div>
        </div>
      </div>

      <table className="w-full border-collapse text-sm" data-testid="note-lines">
        <thead>
          <tr className="border-y border-slate-500 text-left text-xs">
            <th className="py-1">品名</th>
            <th className="py-1 text-right">数量</th>
            <th className="py-1 text-right">単価</th>
            <th className="py-1 text-right">金額</th>
          </tr>
        </thead>
        <tbody>
          {billLines(sale.items).map((line, index) =>
            line.kind === "set" ? (
              <tr key={line.key} className="border-b border-slate-200" data-testid="set-line">
                <td className="py-1" data-testid="set-title">
                  <span data-testid="line-no">{index + 1}.</span> {line.reduced ? "※" : ""}<SetTitle set={line.set} />
                </td>
                <td className="py-1 text-right tabular-nums">{line.set.count}</td>
                <td className="py-1 text-right tabular-nums">{setUnitPrice(line) !== null ? plainAmount(setUnitPrice(line)!) : ""}</td>
                <td className="py-1 text-right tabular-nums">{plainAmount(line.total)}</td>
              </tr>
            ) : (
              <tr key={line.key} className="border-b border-slate-200">
                <td className="py-1">
                  <span data-testid="line-no">{index + 1}.</span> {isReduced(line.item.ratePercentage) ? "※" : ""}{line.item.nameJa}{line.item.pack ? `（${line.item.pack.nameJa}）` : ""}
                  <span className="block text-xs text-black">{line.item.nameTh}{line.item.pack ? ` (${line.item.pack.nameTh})` : ""}</span>
                  {line.item.free ? <span className="block text-xs font-semibold text-black">無償</span> : null}
                </td>
                <td className="py-1 text-right tabular-nums">{formatQuantity(line.item.quantity)}{line.item.soldByWeight ? " kg" : ""}</td>
                <td className="py-1 text-right tabular-nums">{plainAmount(line.item.unitPrice)}{line.item.soldByWeight ? "/kg" : ""}</td>
                <td className="py-1 text-right tabular-nums">{plainAmount(line.item.lineTotal)}</td>
              </tr>
            ),
          )}
          {sale.fees.map((fee) => (
            <tr key={fee.id} className="border-b border-slate-200">
              <td className="py-1">{isReduced(fee.ratePercentage) ? "※" : ""}{fee.nameJa}</td>
              <td className="py-1 text-right">1</td>
              <td className="py-1 text-right tabular-nums">{plainAmount(fee.amount)}</td>
              <td className="py-1 text-right tabular-nums">{plainAmount(fee.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <ParcelRows parcels={sale.parcels} money={plainAmount} />

      <div className="flex items-start gap-6">
        {/* The cashier's note for the customer sits left of the totals. */}
        <div className="min-w-0 flex-1">
          {sale.printNote ? (
            <p className="whitespace-pre-wrap break-words text-sm" data-testid="print-note">{sale.printNote}</p>
          ) : null}
        </div>
        <div className="w-72 shrink-0 space-y-3">
          <Totals sale={sale} money={yenAfter} />
          <Payment sale={sale} money={yenAfter} thai />
          <FreeNote sale={sale} />
        </div>
      </div>

      <div className="text-xs text-black">
        <p>配送業者: {CARRIER_NAMES[delivery.carrier].ja}{delivery.trackingNumber ? `　お問い合わせ番号: ${delivery.trackingNumber}` : ""}</p>
        {anyReduced ? <p>{reducedNote}</p> : null}
      </div>
    </article>
  );
}
