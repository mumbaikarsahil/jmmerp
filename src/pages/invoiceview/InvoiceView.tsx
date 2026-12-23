import React, { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { supabase } from "@/lib/supabase";
import QRCode from "react-qr-code";
import { formatCartWeight } from "@/utils/formatWeight";
import {
  Phone,
  CheckCircle2,
  Download,
  ExternalLink,
  Printer,
  Loader2,
} from "lucide-react";

const normalizeUnitStr = (str: string) => String(str || "").toLowerCase().trim();

const getItemObj = (itemsField: any) => {
  if (!itemsField) return null;
  return Array.isArray(itemsField) ? itemsField[0] : itemsField;
};

const getNormalizedQtyForCost = (qty: number, displayUnit: string, dbBaseUnit: string) => {
  const u = normalizeUnitStr(displayUnit);
  const bu = normalizeUnitStr(dbBaseUnit);
  if (["piece", "nug", "pcs", "pc"].includes(u) || ["piece", "nug", "pcs", "pc"].includes(bu)) return qty;

  let parsedUnit = u;
  const match = u.match(/^([\d.]+)\s*(kg|g|gm|gram|l|ml)$/i);
  if (match) parsedUnit = match[2].toLowerCase();

  if (["g", "gm", "gram", "grams", "ग्रॅम", "ग्राम"].includes(bu)) {
    if (parsedUnit === "kg") return qty * 1000;
    return qty;
  }
  if (["kg", "litre", "l", "ml"].includes(bu) || !bu) {
    if (["g", "gm", "gram", "grams", "ग्रॅम", "ग्राम", "ml"].includes(parsedUnit)) return qty / 1000;
    if (parsedUnit === "kg" && qty >= 20) return qty / 1000;
    return qty;
  }
  return qty;
};

export default function InvoiceView() {
  const { id } = useParams();
  const [order, setOrder] = useState<any>(null);
  const [items, setItems] = useState<any[]>([]);
  const [payments, setPayments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchBill();
  }, [id]);

  const fetchBill = async () => {
    if (!id) return;

    try {
      const { data: orderData, error: orderError } = await (supabase as any)
        .from("orders")
        .select(`
          *,
          customers(full_name, phone_number),
          tenants(tenant_name, tenant_logo, tenant_address, tenant_contact_name, tenant_phone)
        `)
        .eq("id", id)
        .single();

      if (orderError) throw orderError;
      if (!orderData) throw new Error("Order not found");

      const currentOrder = orderData as any;

      const { data: itemsData, error: itemsError } = await (supabase as any)
        .from("order_items")
        .select(`
          *,
          items ( item_name, base_unit, item_type, selling_price, size ),
          order_item_ingredients (
            custom_quantity, unit,
            items ( item_name, selling_price, base_unit, item_type, size )
          )
        `)
        .eq("order_id", currentOrder.id);

      if (itemsError) throw itemsError;

      const { data: paymentsData } = await (supabase as any)
        .from("payments")
        .select("*")
        .eq("order_id", currentOrder.id);

      setOrder(currentOrder);
      setItems(itemsData || []);
      setPayments(paymentsData || []);
    } catch (error) {
      console.error("Error fetching invoice:", error);
    } finally {
      setLoading(false);
    }
  };

  const safeNumber = (value: any) => Number(value || 0);

  if (loading) {
    return (
      <div className="h-[100dvh] flex flex-col items-center justify-center bg-zinc-50">
        <Loader2 className="h-8 w-8 animate-spin text-orange-600 mb-4" />
        <p className="text-zinc-500 font-bold">Fetching JMM Receipt...</p>
      </div>
    );
  }

  if (!order) {
    return (
      <div className="h-[100dvh] flex items-center justify-center bg-zinc-50 text-zinc-500 font-bold">
        Invoice not found or link expired.
      </div>
    );
  }

  const totalPaid = payments.reduce((sum, p) => sum + safeNumber(p.amount), 0);
  const balanceDue = Math.max(0, safeNumber(order.total_amount) - totalPaid);
  const isPaid = balanceDue <= 0;

  const formatPaymentMethod = (method?: string) => {
    const m = String(method || "PAID").toUpperCase();
    if (m === "BANK_TRANSFER") return "Bank Transfer";
    if (m === "ADVANCE") return "Advance Credit";
    return m;
  };

  const uniqueMethods = Array.from(
    new Set(payments.map((p) => formatPaymentMethod(p.payment_method)))
  );

  const paymentSummaryLabel =
    payments.length === 0
      ? "UNPAID (UDHAAR)"
      : uniqueMethods.length > 1
      ? `SPLIT (${uniqueMethods.join(" + ")})`
      : uniqueMethods[0];

  // Extract & deduplicate Oil and Labour services cleanly (matching Sales.tsx)
  const extractedServicesMap: Record<string, number> = {};
  const physicalItems: any[] = [];
  let totalMaterialCost = 0;

  const hasStandaloneServices = items.some((oi) => {
    const obj = getItemObj(oi.items);
    return (
      obj?.item_type === "SERVICE" ||
      obj?.item_name?.includes("Labour") ||
      obj?.item_name?.includes("मजूरी")
    );
  });

  items.forEach((oi) => {
    const itemObj = getItemObj(oi.items);
    const isStandaloneService =
      itemObj?.item_type === "SERVICE" ||
      itemObj?.item_name?.includes("Labour") ||
      itemObj?.item_name?.includes("मजूरी");

    if (!isStandaloneService) {
      const spices: any[] = [];
      let embeddedServiceCount = 0;
      let ingredientsTotal = 0;

      if (oi.order_item_ingredients && oi.order_item_ingredients.length > 0) {
        oi.order_item_ingredients.forEach((ing: any) => {
          const ingObj = getItemObj(ing.items);

          if (ingObj?.item_type === "SERVICE" || ing.unit === "SERVICE") {
            const chargePerUnit =
              safeNumber(ing.custom_quantity) * safeNumber(ingObj?.selling_price);
            const totalCharge = chargePerUnit * Math.abs(safeNumber(oi.quantity));
            const svcName = ingObj?.item_name || "Service";
            extractedServicesMap[svcName] = (extractedServicesMap[svcName] || 0) + totalCharge;
            embeddedServiceCount++;
          } else {
            const rawPrice = safeNumber(ingObj?.selling_price);
            const normalizedQty = getNormalizedQtyForCost(
              ing.custom_quantity,
              ing.unit,
              ingObj?.base_unit || "kg"
            );
            ingredientsTotal += normalizedQty * rawPrice;
            spices.push(ing);
          }
        });

        totalMaterialCost += ingredientsTotal * Math.abs(safeNumber(oi.quantity));

        if (embeddedServiceCount === 0 && !hasStandaloneServices && spices.length > 0) {
          const itemTotal = Math.abs(safeNumber(oi.quantity) * safeNumber(oi.price_at_order));
          const diff = Math.round(itemTotal - ingredientsTotal * Math.abs(safeNumber(oi.quantity)));
          if (diff > 0) {
            extractedServicesMap["मजुरी / Labour & Oil"] =
              (extractedServicesMap["मजुरी / Labour & Oil"] || 0) + diff;
          }
        }
      } else {
        totalMaterialCost += Math.abs(safeNumber(oi.quantity) * safeNumber(oi.price_at_order));
      }

      physicalItems.push({
        ...oi,
        items: itemObj,
        cleanSpices: spices,
      });
    }
  });

  // Process standalone services & deduplicate against embedded ones
  items.forEach((oi) => {
    const itemObj = getItemObj(oi.items);
    const isStandaloneService =
      itemObj?.item_type === "SERVICE" ||
      itemObj?.item_name?.includes("Labour") ||
      itemObj?.item_name?.includes("मजूरी");
    if (isStandaloneService) {
      const charge = Math.abs(safeNumber(oi.quantity) * safeNumber(oi.price_at_order));
      const name = itemObj?.item_name || "Service";
      if (!extractedServicesMap[name] || extractedServicesMap[name] < charge) {
        extractedServicesMap[name] = charge;
      }
    }
  });

  totalMaterialCost = Math.round(totalMaterialCost);
  const extractedServices = Object.entries(extractedServicesMap)
    .map(([name, total]) => ({ name, total: Math.round(total) }))
    .filter((s) => s.total > 0);

  const deliveryCharge = safeNumber(order.delivery_charge);
  const discountAmount = safeNumber(order.discount_amount);

  const businessName = "जय महाराष्ट्र मसाले";
  const branchName = "(करी रोड)";
  const tagline = "आम्ही सर्व प्रकारचे मसाले ऑर्डर प्रमाणे भाजून व कुटून देतो.";
  const tenantLogo = order.tenants?.tenant_logo || "/jmmbill.png";
  const tenantAddress =
    order.tenants?.tenant_address ||
    "दुकान नं. 3, बावला मस्जिद शेजारी, डिलाईल रोड, ना. म. जोशी मार्ग, करीरोड, मुंबई - 400013.";
  const tenantPhone = order.tenants?.tenant_phone
    ? String(order.tenants.tenant_phone)
    : "98679 87460 / 98679 95629";

  const customerName = order.customers?.full_name || "Walk-in Customer";
  const customerPhone = order.customers?.phone_number || "";
  const customerAddress = order.customer_address || "";

  // Only generate UPI link for actual pending balance
  const upiLink =
    balanceDue > 0
      ? `upi://pay?pa=9867987460@okbizaxis&pn=JMM&cu=INR&am=${balanceDue.toFixed(2)}`
      : "";

  const handlePrint = () => {
    window.print();
  };

  const downloadQR = () => {
    const svg = document.getElementById("payment-qr-code");
    if (!svg) return;
    const svgData = new XMLSerializer().serializeToString(svg);
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    const img = new Image();
    img.onload = () => {
      canvas.width = img.width;
      canvas.height = img.height;
      ctx?.drawImage(img, 0, 0);
      const pngFile = canvas.toDataURL("image/png");
      const downloadLink = document.createElement("a");
      downloadLink.download = "JMM-Payment-QR.png";
      downloadLink.href = `${pngFile}`;
      downloadLink.click();
    };
    img.src = "data:image/svg+xml;base64," + btoa(svgData);
  };

  return (
    <>
      <style>
        {`          
          @import url('https://fonts.googleapis.com/css2?family=Yatra+One&display=swap');

          @media print {
            body { background-color: white !important; margin: 0; padding: 0; }
            .no-print { display: none !important; }
            .print-exact { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
            .invoice-container { box-shadow: none !important; margin: 0 !important; width: 100% !important; max-width: 100% !important; border: 0 !important; }
          }
        `}
      </style>

      <div className="min-h-screen bg-zinc-100 py-6 px-2 md:py-10 md:px-8 flex flex-col items-center font-sans">
        <div className="w-full max-w-[800px] flex justify-end gap-3 mb-4 no-print px-2">
          <button
            onClick={handlePrint}
            className="flex items-center gap-2 bg-zinc-900 hover:bg-zinc-800 text-white px-5 py-2.5 rounded-xl font-bold text-sm shadow-md transition-transform active:scale-95"
          >
            <Printer size={18} /> Print Bill
          </button>
        </div>

        <div className="w-full max-w-[800px] bg-white shadow-xl invoice-container border border-zinc-300 relative overflow-hidden rounded-xl sm:rounded-none">
          <div className="h-3 w-full bg-black print-exact"></div>

          <div className="p-4 sm:p-8">
            <div className="text-center mb-6 flex flex-col items-center">
              {tenantLogo && (
                <img
                  src={tenantLogo}
                  alt="JMM Logo"
                  className="h-28 w-auto object-contain mb-1 print-exact"
                />
              )}
              <h1 className="text-3xl sm:text-5xl font-black text-black tracking-tight print-exact font-['Yatra_One'] -mt-3">
                {businessName}
              </h1>
              <h2 className="text-xl sm:text-2xl font-black text-black tracking-tight print-exact font-['Yatra_One'] mb-2">
                {branchName}
              </h2>

              <h3 className="text-sm sm:text-base font-black text-zinc-800 mb-2">{tagline}</h3>
              <p className="text-xs sm:text-sm text-zinc-700 font-bold max-w-lg mx-auto leading-relaxed border-t border-dashed border-zinc-400 pt-2 px-4">
                {tenantAddress}
              </p>

              <div className="flex justify-center items-center gap-4 mt-2 text-sm sm:text-base font-black text-black">
                <span className="flex items-center gap-1.5">
                  <Phone className="h-4 w-4" /> {tenantPhone}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 border-2 border-black mb-6 print-exact text-sm font-bold text-black">
              <div className="border-r-2 border-b-2 border-black p-2 bg-zinc-100 print-exact flex items-center justify-center">
                नाव (Name)
              </div>
              <div className="border-b-2 border-black p-2 md:border-r-2 flex items-center col-span-1 md:col-span-1 truncate">
                {customerName}
              </div>
              <div className="border-r-2 border-b-2 border-black p-2 bg-zinc-100 print-exact flex items-center justify-center">
                मोबाईल (Mobile)
              </div>
              <div className="border-b-2 border-black p-2 flex items-center truncate">
                {customerPhone || "-"}
              </div>
              <div className="border-r-2 border-black p-2 bg-zinc-100 print-exact flex items-center justify-center">
                बिल क्र. (Bill No)
              </div>
              <div className="border-r-2 border-black p-2 flex items-center text-black print-exact">
                {order.order_number}
              </div>
              <div className="border-r-2 border-black p-2 bg-zinc-100 print-exact flex items-center justify-center">
                दिनांक (Date)
              </div>
              <div className="border-black p-2 flex items-center">
                {new Date(order.created_at).toLocaleDateString("en-IN")}
              </div>
            </div>

            {customerAddress && (
              <div className="border-2 border-black border-t-0 -mt-[26px] mb-6 p-2 text-sm font-bold text-black flex print-exact">
                <span className="bg-zinc-100 border-r-2 border-black px-2 mr-2 py-1 -my-2 -ml-2 flex items-center justify-center whitespace-nowrap">
                  पत्ता (Address):
                </span>
                <span>{customerAddress}</span>
              </div>
            )}

            <table className="w-full border-collapse border-2 border-black text-sm font-bold text-black mb-6 print-exact">
              <thead>
                <tr className="bg-zinc-100 print-exact border-b-2 border-black text-center">
                  <th className="border-r-2 border-black px-3 py-2 w-[60%]">
                    तपशील (Item Details)
                  </th>
                  <th className="border-r-2 border-black px-3 py-2 w-[20%]">वजन (Qty)</th>
                  <th className="px-3 py-2 w-[20%]">किंमत (Price)</th>
                </tr>
              </thead>
              <tbody>
                {physicalItems.map((item, idx) => {
                  const hasCustomIngredients = item.cleanSpices && item.cleanSpices.length > 0;

                  let givenTag = "";
                  const handedOverQty = Number(item.handed_over_qty || 0);
                  if (handedOverQty > 0) {
                    if (handedOverQty === item.quantity || item.quantity === 1) {
                      givenTag = " (हातोहात)";
                    } else {
                      givenTag = ` (${handedOverQty} हातोहात)`;
                    }
                  }

                  return (
                    <React.Fragment key={idx}>
                      {hasCustomIngredients ? (
                        item.cleanSpices.map((ing: any, i: number) => {
                          if (ing.custom_quantity <= 0) return null;

                          const ingObj = getItemObj(ing.items);
                          const rawPrice = safeNumber(ingObj?.selling_price);
                          const normalizedQty = getNormalizedQtyForCost(
                            ing.custom_quantity,
                            ing.unit,
                            ingObj?.base_unit || "kg"
                          );
                          const lineCost = normalizedQty * rawPrice;

                          return (
                            <tr key={`${idx}-${i}`} className="border-b border-black">
                              <td className="border-r-2 border-black px-3 py-2">
                                <span className="text-black font-bold">
                                  {ingObj?.item_name || "Spice"}
                                </span>
                              </td>
                              <td className="border-r-2 border-black px-3 py-2 text-center align-middle whitespace-nowrap">
                                {formatCartWeight(
                                  ing.custom_quantity,
                                  ing.unit,
                                  ingObj?.size,
                                  ingObj?.item_name
                                )}
                                {givenTag && (
                                  <div className="text-[11px] mt-1 text-zinc-600">{givenTag}</div>
                                )}
                              </td>
                              <td className="px-3 py-2 text-right align-middle">
                                {Math.round(lineCost)}
                              </td>
                            </tr>
                          );
                        })
                      ) : (
                        (() => {
                          const sizeStr = item.items?.size ? ` (${item.items.size})` : "";
                          const printUnit = item.unit || item.items?.base_unit || "pc";

                          return (
                            <tr className="border-b border-black">
                              <td className="border-r-2 border-black px-3 py-2">
                                <span className="text-black font-bold">
                                  {item.items?.item_name || "Unknown Item"}
                                  {sizeStr}
                                </span>
                              </td>
                              <td className="border-r-2 border-black px-3 py-2 text-center align-middle whitespace-nowrap">
                                {formatCartWeight(
                                  Math.abs(item.quantity),
                                  printUnit,
                                  item.items?.size,
                                  item.items?.item_name
                                )}
                                {givenTag && (
                                  <div className="text-[11px] mt-1 text-zinc-600">{givenTag}</div>
                                )}
                              </td>
                              <td className="px-3 py-2 text-right align-middle">
                                {Math.floor(
                                  Math.abs(item.quantity * safeNumber(item.price_at_order))
                                )}
                              </td>
                            </tr>
                          );
                        })()
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>

            <div className="flex justify-end">
              <table className="w-full sm:w-[60%] border-collapse border-2 border-black text-sm font-bold text-black print-exact">
                <tbody>
                  <tr className="border-b border-black">
                    <td className="border-r-2 border-black px-3 py-2 text-right w-[60%]">
                      फक्त मालाची किंमत (Material Cost)
                    </td>
                    <td className="px-3 py-2 text-right w-[40%]">
                      {totalMaterialCost.toFixed(0)}
                    </td>
                  </tr>

                  {extractedServices.map((svc, idx) => (
                    <tr key={`svc-${idx}`} className="border-b border-black">
                      <td className="border-r-2 border-black px-3 py-2 text-right">{svc.name}</td>
                      <td className="px-3 py-2 text-right">{svc.total.toFixed(0)}</td>
                    </tr>
                  ))}

                  {deliveryCharge > 0 && (
                    <tr className="border-b border-black">
                      <td className="border-r-2 border-black px-3 py-2 text-right">
                        डिलीव्हरी फी (Delivery Fee)
                      </td>
                      <td className="px-3 py-2 text-right">{deliveryCharge.toFixed(0)}</td>
                    </tr>
                  )}

                  {discountAmount > 0 && (
                    <tr className="border-b border-black">
                      <td className="border-r-2 border-black px-3 py-2 text-right">
                        सवलत (Discount)
                      </td>
                      <td className="px-3 py-2 text-right">-{discountAmount.toFixed(0)}</td>
                    </tr>
                  )}

                  <tr className="border-b-2 border-black bg-zinc-100 print-exact text-lg font-black">
                    <td className="border-r-2 border-black px-3 py-3 text-right">
                      एकूण बिलाची रक्कम (Grand Total)
                    </td>
                    <td className="px-3 py-3 text-right text-black">
                      {safeNumber(order.total_amount).toFixed(0)}
                    </td>
                  </tr>

                  {totalPaid > 0 && (
                    <>
                      <tr className="border-b border-black">
                        <td className="border-r-2 border-black px-3 py-2 text-right text-black font-black">
                          {balanceDue > 0
                            ? "ऍडव्हान्स जमा (Advance Paid)"
                            : "जमा रक्कम (Total Paid)"}
                        </td>
                        <td className="px-3 py-2 text-right text-emerald-700 font-black">
                          ₹{totalPaid.toFixed(0)}
                        </td>
                      </tr>

                      {payments.map((p, idx) => (
                        <tr
                          key={p.id || `pay-${idx}`}
                          className="border-b border-zinc-300 bg-zinc-50/70 text-xs"
                        >
                          <td className="border-r-2 border-black px-3 py-1.5 text-right text-zinc-700 font-semibold">
                            via {formatPaymentMethod(p.payment_method)}
                            {p.payment_type === "ADVANCE" ? " (Advance)" : ""}
                          </td>
                          <td className="px-3 py-1.5 text-right text-zinc-800 font-bold">
                            ₹{safeNumber(p.amount).toFixed(0)}
                          </td>
                        </tr>
                      ))}
                    </>
                  )}

                  {balanceDue > 0 ? (
                    <tr className="bg-amber-50 print-exact text-lg font-black">
                      <td className="border-r-2 border-black px-3 py-3 text-right text-black">
                        बाकी रक्कम (Balance Due)
                      </td>
                      <td className="px-3 py-3 text-right text-rose-700">
                        ₹{balanceDue.toFixed(0)}
                      </td>
                    </tr>
                  ) : (
                    <tr className="bg-emerald-50 print-exact text-sm font-black">
                      <td className="border-r-2 border-black px-3 py-2 text-right text-emerald-800">
                        पेमेंट स्थिती (Status)
                      </td>
                      <td className="px-3 py-2 text-right text-emerald-800">
                        PAID • {paymentSummaryLabel}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="mt-10 pt-8 border-t-2 border-dashed border-zinc-400 text-center flex flex-col items-center">
              {!isPaid && balanceDue > 0 && (
                <div className="flex flex-col items-center justify-center mb-8 no-print bg-zinc-50 p-6 rounded-3xl border border-zinc-200 shadow-sm w-full sm:w-auto">
                  <a
                    href={upiLink}
                    className="bg-white p-3 rounded-2xl shadow-md border border-zinc-200 hover:scale-105 transition-transform cursor-pointer block"
                  >
                    <QRCode id="payment-qr-code" value={upiLink} size={150} />
                  </a>

                  <h3 className="mt-4 text-lg font-black text-zinc-900">
                    Scan to Pay Pending: ₹{balanceDue.toFixed(0)}
                  </h3>
                  <p className="text-xs font-bold text-zinc-500 uppercase tracking-widest mt-1 mb-4">
                    पेमेंट केल्यावर कृपया स्क्रीनशॉट पाठवा
                  </p>

                  <div className="flex gap-2">
                    <a
                      href={upiLink}
                      className="flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 rounded-xl text-xs font-bold shadow-sm transition-colors md:hidden"
                    >
                      <ExternalLink size={14} /> Pay Now
                    </a>
                    <button
                      onClick={downloadQR}
                      className="flex items-center gap-2 bg-white border border-zinc-300 text-zinc-700 hover:bg-zinc-100 px-4 py-2 rounded-xl text-xs font-bold shadow-sm transition-colors"
                    >
                      <Download size={14} /> Download QR
                    </button>
                  </div>
                </div>
              )}

              <div className="flex justify-center items-center gap-2 mb-2 no-print">
                {isPaid ? (
                  <span className="bg-emerald-100 text-emerald-800 px-4 py-1.5 rounded-full text-sm font-black flex items-center gap-1.5 border border-emerald-200 shadow-sm">
                    <CheckCircle2 className="h-4.5 w-4.5" /> Payment Complete ({paymentSummaryLabel})
                  </span>
                ) : (
                  <span className="bg-amber-100 text-amber-800 px-4 py-1.5 rounded-full text-sm font-black flex items-center gap-1.5 border border-amber-200 shadow-sm">
                    <Loader2 className="h-4.5 w-4.5 animate-spin" /> Pending Dues: ₹{balanceDue.toFixed(0)}
                  </span>
                )}
              </div>

              <p className="text-sm font-black text-black uppercase tracking-widest mt-4">
                धन्यवाद! पुन्हा भेट द्या.
              </p>

              <div className="mt-4 w-full flex flex-col gap-1 text-[12px] font-bold text-zinc-500 pt-2 text-center no-print border-t border-zinc-200">
                <span>www.thejmmindia.com</span>
                <span>This is a computer-generated invoice via Biillo OS.</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
