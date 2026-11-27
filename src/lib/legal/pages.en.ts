import type { LegalCatalog } from "./types.ts";

// English version of pages.ru.ts (same sections, same order).
const UPDATED = "Version of 27 November 2026";

export const LEGAL_EN: LegalCatalog = {
  about: {
    title: "About Us",
    description: "Bassar Electronics LLP is the official Garmin distributor in Kazakhstan. Company details.",
    updated: UPDATED,
    sections: [
      {
        blocks: [
          { kind: "p", text: "The garmin.2well.cloud online store is operated by Bassar Electronics LLP, the official Garmin distributor in the Republic of Kazakhstan. For more than 20 years we have supplied genuine Garmin products: smartwatches and fitness trackers, bike computers, navigators, fishfinders, aviation and automotive equipment, and accessories." },
          { kind: "p", text: "All products are officially imported and come with the manufacturer's warranty and service support in Kazakhstan. Prices on the site are in Kazakhstani tenge (₸)." },
        ],
      },
      {
        heading: "What we offer",
        blocks: [
          { kind: "list", items: [
            "genuine Garmin devices with the official warranty;",
            "delivery across Kazakhstan and pickup in Almaty;",
            "secure online payment by VISA and Mastercard bank cards;",
            "advice on choosing, setting up and servicing your device.",
          ] },
        ],
      },
      { heading: "Company details", blocks: [{ kind: "requisites" }] },
    ],
  },

  contact: {
    title: "Contact Us",
    description: "Address, phone numbers, e-mail and opening hours of the Garmin store in Almaty.",
    updated: UPDATED,
    sections: [
      {
        blocks: [
          { kind: "p", text: "We are happy to answer questions about products, orders, delivery, payment, returns and warranty. If your question is about an order, please include the order number." },
          { kind: "contacts" },
        ],
      },
      {
        heading: "Legal information",
        blocks: [{ kind: "requisites" }],
      },
    ],
  },

  "shipping-returns": {
    title: "Shipping, Returns & Refunds",
    description: "Delivery across Kazakhstan, store pickup, returns and exchanges, and refunds.",
    updated: UPDATED,
    sections: [
      {
        heading: "Delivery",
        blocks: [
          { kind: "list", items: [
            "We deliver orders across Kazakhstan by courier.",
            "Delivery costs 1 500 ₸ and is free for orders from 30 000 ₸. The exact cost is shown at checkout before you pay.",
            "Estimated time: 1–2 working days in Almaty, 2–7 working days to other cities after the order is confirmed. Times may change for reasons beyond the seller's control.",
            "When you receive the order, check the packaging, contents and condition of the goods in the courier's presence.",
          ] },
        ],
      },
      {
        heading: "Store pickup",
        blocks: [
          { kind: "p", text: "You can collect your order free of charge at our store: 154 Panfilov St., Almaty, daily from 10:00 to 19:00. We will let you know when the order is ready. Please give your order number at pickup." },
        ],
      },
      {
        heading: "Returns and exchanges of goods of proper quality",
        blocks: [
          { kind: "p", text: "Under the Law of the Republic of Kazakhstan \"On Consumer Protection\" you may return or exchange goods of proper quality within 14 calendar days of purchase (not counting the day of purchase), provided that:" },
          { kind: "list", items: [
            "the item has not been used or activated (not paired with a Garmin Connect account);",
            "its appearance, properties, seals and labels are intact;",
            "it is complete and in its original packaging;",
            "you have proof of purchase (receipt or order number).",
          ] },
          { kind: "p", text: "To arrange a return, contact us by phone or e-mail as listed on the Contact Us page. Return shipping for goods of proper quality is paid by the buyer." },
        ],
      },
      {
        heading: "Defective goods",
        blocks: [
          { kind: "p", text: "If an item turns out to be defective, you may ask for a replacement, free repair, a proportionate price reduction or a refund. The item may be sent to an authorised service centre for inspection. The warranty period is shown on the product page and under My devices in your account." },
        ],
      },
      {
        heading: "Refunds",
        blocks: [
          { kind: "list", items: [
            "Money is refunded the same way the order was paid. Card payments are refunded to the same card.",
            "The refund is issued within 10 calendar days after we receive the item and confirm the return. When it reaches your card depends on your bank, usually 3 to 30 working days.",
            "If a paid order is cancelled before it ships, the full amount is refunded, including delivery.",
          ] },
        ],
      },
    ],
  },

  payment: {
    title: "Payment",
    description: "How to pay for your order by VISA or Mastercard: steps, security and refunds.",
    updated: UPDATED,
    sections: [
      {
        heading: "Payment methods",
        blocks: [
          { kind: "p", text: "All prices on the site are in Kazakhstani tenge (₸). Orders are paid online by VISA or Mastercard bank card. Payments are processed by the payment provider Freedom Pay." },
          { kind: "cards" },
        ],
      },
      {
        heading: "How to pay",
        blocks: [
          { kind: "list", ordered: true, items: [
            "Add products to your cart and choose Checkout.",
            "Enter your contact details and choose delivery or store pickup. The total to pay, including delivery and discounts, is shown before payment.",
            "Confirm the order — you will be taken to the secure Freedom Pay payment page.",
            "Enter the card number, expiry date, cardholder name and CVV/CVC code.",
            "Confirm the payment with the 3-D Secure code (Visa Secure or Mastercard Identity Check) sent by your bank.",
            "After a successful payment you return to the site and receive an order confirmation. The order status is shown in your account.",
          ] },
        ],
      },
      {
        heading: "Payment security",
        blocks: [
          { kind: "p", text: "Card details are entered only on the payment provider's secure page and sent over an encrypted TLS connection. The payment page complies with the PCI DSS security standard. The store never receives or stores your card number or CVV/CVC code." },
          { kind: "p", text: "If a payment fails, check the card details and available balance or contact your bank. No money is taken for a failed payment." },
        ],
      },
      {
        heading: "Refunds",
        blocks: [
          { kind: "p", text: "If an order is cancelled or an item is returned, the money goes back to the card used for payment. When it arrives depends on your bank, usually 3 to 30 working days. See Shipping, Returns & Refunds for details." },
        ],
      },
    ],
  },

  offer: {
    title: "Public Offer",
    description: "Public offer agreement for retail sales through the garmin.2well.cloud online store.",
    updated: UPDATED,
    sections: [
      {
        heading: "1. General provisions",
        blocks: [
          { kind: "list", items: [
            "1.1. This document is a public offer by Bassar Electronics LLP (the Seller) under Article 395 of the Civil Code of the Republic of Kazakhstan and sets out the terms of retail sale of goods through the garmin.2well.cloud online store (the Site).",
            "1.2. Placing an order on the Site is acceptance of this offer. From that moment an agreement on these terms is concluded between the Seller and the individual or legal entity who placed the order (the Buyer).",
            "1.3. The Seller may change the terms of the offer. Changes take effect when published on the Site and do not apply to orders placed before publication.",
          ] },
        ],
      },
      {
        heading: "2. Subject of the agreement",
        blocks: [
          { kind: "p", text: "2.1. The Seller undertakes to transfer ownership of the goods to the Buyer, and the Buyer undertakes to pay for and accept the goods on the terms of this offer. The name, quantity, price and delivery method are stated in the order." },
          { kind: "p", text: "2.2. Images and descriptions on the Site are for information; colour and some details may differ slightly from the actual goods." },
        ],
      },
      {
        heading: "3. Placing an order",
        blocks: [
          { kind: "list", items: [
            "3.1. The Buyer places an order on the Site, giving accurate contact details and a delivery address.",
            "3.2. After placing the order the Buyer receives a confirmation with the order number.",
            "3.3. If an ordered item is out of stock, the Seller informs the Buyer and offers a replacement or cancels the order with a full refund.",
          ] },
        ],
      },
      {
        heading: "4. Price and payment",
        blocks: [
          { kind: "list", items: [
            "4.1. Prices are in Kazakhstani tenge (₸). The price is fixed when the order is placed.",
            "4.2. Payment is made online by VISA or Mastercard bank card through the payment provider Freedom Pay, as described on the Payment page.",
            "4.3. The Buyer's payment obligation is fulfilled when confirmation of a successful payment is received.",
          ] },
        ],
      },
      {
        heading: "5. Delivery and transfer of goods",
        blocks: [
          { kind: "list", items: [
            "5.1. Goods are delivered to the address given by the Buyer or handed over at the pickup point. Delivery cost and times are shown on the Shipping, Returns & Refunds page and at checkout.",
            "5.2. Ownership and the risk of accidental loss or damage pass to the Buyer when the goods are handed to the Buyer or their representative.",
            "5.3. On receipt the Buyer checks the quantity, completeness and appearance of the goods.",
          ] },
        ],
      },
      {
        heading: "6. Returns and exchanges",
        blocks: [
          { kind: "list", items: [
            "6.1. Goods of proper quality may be returned or exchanged within 14 calendar days of purchase if their appearance, properties, completeness, packaging and proof of purchase are preserved.",
            "6.2. If defects are found, the Buyer has the rights provided by the Law of the Republic of Kazakhstan \"On Consumer Protection\" within the warranty period.",
            "6.3. Money is refunded to the bank card used for payment.",
          ] },
        ],
      },
      {
        heading: "7. Liability",
        blocks: [
          { kind: "list", items: [
            "7.1. The parties are liable in accordance with the laws of the Republic of Kazakhstan.",
            "7.2. The Seller is not liable for damage caused by improper use of the goods or failure to follow the manufacturer's instructions.",
            "7.3. The parties are released from liability in the event of force majeure.",
          ] },
        ],
      },
      {
        heading: "8. Personal data",
        blocks: [
          { kind: "p", text: "8.1. By placing an order the Buyer consents to the collection and processing of their personal data for performance of the agreement in accordance with the Privacy Policy published on the Site." },
        ],
      },
      {
        heading: "9. Disputes",
        blocks: [
          { kind: "p", text: "9.1. Disputes are settled by negotiation. Claims are sent to the Seller's e-mail or postal address and are reviewed within 10 calendar days. If no agreement is reached, the dispute is settled in court under the laws of the Republic of Kazakhstan." },
        ],
      },
      { heading: "10. Seller details", blocks: [{ kind: "requisites" }] },
    ],
  },

  privacy: {
    title: "Privacy Policy",
    description: "How Bassar Electronics LLP collects, uses and protects customers' personal data.",
    updated: UPDATED,
    sections: [
      {
        heading: "1. General provisions",
        blocks: [
          { kind: "p", text: "This policy sets out how personal data of users of garmin.2well.cloud is collected, processed and protected in accordance with the Law of the Republic of Kazakhstan \"On Personal Data and Their Protection\". The owner and operator of the personal data database is Bassar Electronics LLP." },
        ],
      },
      {
        heading: "2. What data we collect",
        blocks: [
          { kind: "list", items: [
            "first and last name, phone number, e-mail address;",
            "delivery address;",
            "details of orders, purchases and registered devices;",
            "gender and date of birth — only if you provide them;",
            "technical data: IP address, browser and device type, cookies, pages you visited.",
          ] },
          { kind: "p", text: "Bank card details are entered on the payment provider's page and are never passed to or stored by us." },
        ],
      },
      {
        heading: "3. Why we process data",
        blocks: [
          { kind: "list", items: [
            "to place, pay for, deliver and hand over orders;",
            "to register and run your account and provide warranty service;",
            "to contact you about your order;",
            "to improve the site and analyse traffic;",
            "to send news and offers — only with your consent; you can unsubscribe at any time.",
          ] },
        ],
      },
      {
        heading: "4. Sharing with third parties",
        blocks: [
          { kind: "p", text: "We share data only as far as needed to fulfil the order: with courier services (name, phone, address), with the payment provider Freedom Pay (amount and order number), and with public authorities where the law requires. We do not sell personal data." },
        ],
      },
      {
        heading: "5. Storage and protection",
        blocks: [
          { kind: "p", text: "Data is stored in the Republic of Kazakhstan for no longer than needed for its purposes or required by law. We use organisational and technical safeguards: encrypted connections, restricted staff access and activity logging." },
        ],
      },
      {
        heading: "6. Cookies",
        blocks: [
          { kind: "p", text: "The site uses cookies for the cart, account sign-in, remembering your language and traffic analysis. You can limit cookies in your browser settings, but some features may stop working." },
        ],
      },
      {
        heading: "7. Your rights",
        blocks: [
          { kind: "p", text: "You may find out what data of yours we process, ask us to correct, complete, block or delete it, and withdraw your consent by writing to the e-mail on the Contact Us page. We will reply within the time set by law." },
        ],
      },
      {
        heading: "8. Operator contacts",
        blocks: [{ kind: "requisites" }],
      },
    ],
  },

  terms: {
    title: "Terms of Use",
    description: "Rules for using the garmin.2well.cloud website.",
    updated: UPDATED,
    sections: [
      {
        heading: "1. General provisions",
        blocks: [
          { kind: "p", text: "The garmin.2well.cloud website belongs to Bassar Electronics LLP. By using the site you agree to these terms. Purchases are governed by the Public Offer and personal data processing by the Privacy Policy." },
        ],
      },
      {
        heading: "2. Account",
        blocks: [
          { kind: "p", text: "To place orders and use your account you can sign up with your phone number. You are responsible for the accuracy of your details and for keeping access to your account secure." },
        ],
      },
      {
        heading: "3. Intellectual property",
        blocks: [
          { kind: "p", text: "Garmin and the Garmin logo are trademarks of Garmin Ltd. or its subsidiaries. Site materials — text, images and design — are protected by copyright and may not be copied without the rights holder's permission." },
        ],
      },
      {
        heading: "4. Product and price information",
        blocks: [
          { kind: "p", text: "We aim to keep product, stock and price information up to date. If we find an error, we will contact you before shipping and offer to confirm the order at the correct price or cancel it with a full refund." },
        ],
      },
      {
        heading: "5. Conduct",
        blocks: [
          { kind: "list", items: [
            "do not disrupt the site or attempt unauthorised access;",
            "do not use the site for unlawful purposes;",
            "do not give false information when placing orders.",
          ] },
        ],
      },
      {
        heading: "6. Limitation of liability",
        blocks: [
          { kind: "p", text: "The site is provided \"as is\". We are not liable for temporary unavailability for technical reasons or for the content of external sites we link to." },
        ],
      },
      {
        heading: "7. Changes and governing law",
        blocks: [
          { kind: "p", text: "We may change these terms by publishing a new version on the site. These terms are governed by the laws of the Republic of Kazakhstan. Please send questions to the contacts on the Contact Us page." },
        ],
      },
    ],
  },
};
