import type { InvoiceSeller } from "@/lib/invoice/generate";

/** Legal seller printed on every invoice (customer and admin downloads). */
export const invoiceSeller: InvoiceSeller = {
  name: "Jainam Foods",
  addressLines: ["4, Veer Savarkar, Rangbari Road", "Kota, Rajasthan - 324005"],
  phone: "+91 9828802188",
  email: "jainamfoods.kota@gmail.com",
  fssai: "22220078000738",
  gstin: "08AWDPJ4832G1ZM",
};
