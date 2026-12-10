import type { LegalCatalog } from "./types.ts";

// English version of pages.ru.ts (same sections, same order).
const UPDATED = "Version of 27 November 2026";
// Owner's own texts (2026-12-10): Public Offer and Privacy Policy from Bassar Electronics, Russian word for word.
const OFFER_UPDATED = "Version of 30 November 2026";
const PRIVACY_UPDATED = "Version of 10 December 2026";

export const LEGAL_EN: LegalCatalog = {
  about: {
    title: "About Us",
    description: "Bassar Electronics LLP is the official Garmin distributor in Kazakhstan. Contact details.",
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
      { heading: "Contacts", blocks: [{ kind: "contacts" }] },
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
            "Delivery costs 1 500 ₸ and is free for orders from 100 000 ₸. The exact cost is shown at checkout before you pay.",
            "Estimated time: 1–2 working days in Almaty, 2–7 working days to other cities after the order is confirmed. Times may change for reasons beyond the seller's control.",
            "When you receive the order, check the packaging, contents and condition of the goods in the courier's presence.",
          ] },
        ],
      },
      {
        heading: "Store pickup",
        blocks: [
          { kind: "p", text: "You can collect your order free of charge at our store: 310A Rozybakiev St., Almaty, daily from 10:00 to 19:00. We will let you know when the order is ready. Please give your order number at pickup." },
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
    title: "Public offer",
    description: "Public offer agreement of the garmin.kz online store: terms of purchase, delivery, payment and returns.",
    updated: OFFER_UPDATED,
    sections: [
      {
        blocks: [
          { kind: "p", text: "This Agreement is a public offer of the garmin.kz online store (the “Online Store”) to individuals and legal entities using the services of the Online Store (the “Buyer”) and sets out the terms for purchasing goods and services through the website www.garmin.kz (the “Website”)." },
        ],
      },
      {
        heading: "1. General provisions",
        blocks: [
          { kind: "p", text: "1.1. This Agreement is concluded between the Buyer and the Online Store at the moment an order is placed and remains in force until the Parties have fully performed their obligations." },
          { kind: "p", text: "1.2. The information published on the Website of the Online Store contains the terms of the offer to purchase goods and constitutes a public offer." },
          { kind: "p", text: "1.3. The Buyer is deemed to have accepted all terms of the offer and its annexes in full and without exception from the moment the order is registered on the Website, which is equivalent to concluding a contract of sale for the ordered goods and services." },
          { kind: "p", text: "1.4. Any adult individual with full legal capacity, or any legal entity, able to accept and pay for the goods in the territory of the Republic of Kazakhstan may make a purchase in the Online Store." },
        ],
      },
      {
        heading: "2. Information about the goods",
        blocks: [
          { kind: "p", text: "2.1. Goods are presented in the catalogue by means of images and text descriptions that are the property of the Online Store and its counterparties." },
          { kind: "p", text: "2.2. The images contain one or more photographs of a particular product and text information: article number, dimensions, contents of the package, description and unit price (whichever of these apply to the particular product)." },
          { kind: "p", text: "2.3. All information materials presented in the Online Store are for reference only and cannot fully convey the properties and characteristics of the goods, including colours, sizes and shapes. If the Buyer has questions about the properties and characteristics of a product, the Buyer should contact the managers of the Online Store for clarification before placing an order." },
          { kind: "p", text: "2.4. At the Buyer’s request, a manager of the Online Store must provide (by telephone or e-mail) any other information that the Buyer considers necessary and sufficient to decide on the purchase." },
        ],
      },
      {
        heading: "3. Purchasing procedure",
        blocks: [
          { kind: "p", text: "3.1. The Buyer may order any product presented on the Website of the Online Store, either independently using the services of the Online Store or by calling the customer service, on the terms of this public offer Agreement." },
          { kind: "p", text: "3.2. When placing an order in the Online Store, the Buyer must provide the personal information and contact details necessary for the Online Store to perform its obligations. The information provided by the Buyer is confidential." },
          { kind: "p", text: "3.3. After the order is placed, the Online Store sends the Buyer a confirmation that the order has been accepted and an invoice stating the name, quantity and price of the selected goods and the total amount of the order, which forms a personalised part of this Agreement. A manager of the Online Store then contacts the Buyer (by telephone or e-mail) to obtain the Buyer’s confirmation of the order." },
          { kind: "p", text: "3.4. If the required models/colours/sizes are not in stock, a manager of the Online Store must inform the Buyer (by telephone or e-mail) and offer to replace the product with a similar one, to place a pre-order for the product that is temporarily out of stock, or to cancel the order and refund any prepayment made." },
        ],
      },
      {
        heading: "4. Delivery and handover of the goods to the Buyer",
        blocks: [
          { kind: "p", text: "4.1. Goods purchased in the Online Store are delivered at the expense of the Online Store for orders over 100,000 (one hundred thousand) tenge, with delivery throughout the Republic of Kazakhstan." },
          { kind: "p", text: "4.2. The ordered goods are dispatched to the Buyer as agreed by the parties. The Online Store cannot guarantee specific delivery times, but guarantees that it will make every effort to keep delivery times as short as possible; nevertheless, delays may occur due to unforeseen circumstances that are not the fault of the Online Store." },
          { kind: "p", text: "4.3. Ownership and the risk of accidental loss of or damage to the goods pass to the Buyer from the moment the goods are handed over to the Buyer or the Buyer’s representative." },
          { kind: "p", text: "4.4. Acceptance of the order by the Buyer is evidenced by payment for the goods and the Buyer’s signature on the accompanying document (for courier delivery), or by notification from the courier service that the goods have been handed over to the Buyer. For courier delivery, the Buyer must check the order for quantity, quality, assortment and completeness in the presence of the person delivering the goods. For delivery by a postal (courier) service, if defects or missing items are found, the Buyer must contact the Online Store and report this within 24 hours of receiving the goods. Once the order has been accepted, claims regarding external defects, quantity, completeness and appearance of the goods are not accepted." },
          { kind: "p", text: "4.5. If the Buyer refuses the order or part of it at the moment of delivery without a valid reason, the Buyer pays the costs of the Online Store for delivering and returning the order. The Buyer is not obliged to compensate the delivery costs of the Online Store if the goods are of improper quality, assortment or completeness." },
          { kind: "p", text: "4.6. If the Goods were delivered to the address and within the time set in the order but were not handed over to the Buyer for reasons beyond the Seller’s control (the Buyer refused to accept Goods of proper quality; the Buyer gave a wrong address when ordering; nobody accepted the Goods at the given address within 10 minutes of the appointed time and nobody answered the telephone number given in the order, etc.), the Online Store has the right to demand that the Buyer reimburse the full cost of the Goods not accepted." },
        ],
      },
      {
        heading: "5. Price and payment",
        blocks: [
          { kind: "p", text: "5.1. Prices in the Online Store are stated in tenge per unit of goods." },
          { kind: "p", text: "5.2. The full cost of the order consists of the price of the goods in the Online Store and the cost of delivery. The total cost of the order is stated in the shipping documents." },
          { kind: "p", text: "5.3. An order placed in the Online Store is paid by the Buyer in cash or by non-cash payment." },
          { kind: "p", text: "5.4. If payment is not made on time, the Online Store reserves the right to cancel the order." },
        ],
      },
      {
        heading: "6. Returns",
        blocks: [
          { kind: "p", text: "6.1. Goods may be returned to the Online Store within 14 (fourteen) days if the goods have not been used and their appearance, consumer properties, original factory packaging, labels and payment documents have been preserved." },
          { kind: "p", text: "6.2. When the Buyer returns goods of proper quality, the Online Store refunds the amount paid for the goods upon their return, less compensation for the actual costs of the Online Store for delivering the goods to the Buyer and receiving the returned goods from the Buyer." },
          { kind: "p", text: "6.3. If the goods are found to be defective, the Buyer has the right to free elimination of the defects, a proportionate reduction of the purchase price, replacement with goods of the same model or any other goods with a corresponding recalculation of the price, or return of the goods and a refund of the money paid for them." },
          { kind: "p", text: "6.4. Claims regarding the quality of the goods are accepted within 24 hours of receipt." },
        ],
      },
      {
        heading: "7. Guarantees and liability of the parties",
        blocks: [
          { kind: "p", text: "7.1. The Online Store is not liable for damage caused to the Buyer by improper use of goods ordered on the Website or by use of the ordered goods for commercial purposes." },
          { kind: "p", text: "7.2. The Online Store is not liable for the Buyer’s wrong choice of the characteristics or versions of the goods that are the subject of the offer Agreement." },
          { kind: "p", text: "7.3. The Online Store guarantees that the goods handed over to the Buyer are of proper quality, are not second-hand and comply with sanitary and hygiene standards." },
          { kind: "p", text: "7.4. The Parties are released from liability for failure to perform or improper performance of their obligations under the Agreement in the event of force majeure." },
        ],
      },
      {
        heading: "8. Other terms",
        blocks: [
          { kind: "p", text: "8.1. The Online Store reserves the right, at its own discretion, to change the range of goods offered on the Website, to regulate access to the purchase of any goods, and to suspend or stop the sale of any goods on the Website." },
          { kind: "p", text: "8.2. This Agreement must be read as published on the Website and shall be applied and interpreted in accordance with the laws of the Republic of Kazakhstan." },
          { kind: "p", text: "8.3. The Online Store reserves the right to amend this Agreement unilaterally, provided that the new version is published on the Website." },
          { kind: "p", text: "8.4. This Agreement takes precedence over other documents published on the Website. If any provision of this Agreement is held invalid, the remaining provisions remain in force." },
          { kind: "p", text: "8.5. All disputes and disagreements arising in the performance of the Parties’ obligations under this Agreement are resolved by negotiation. If they cannot be resolved, the Parties have the right to seek judicial protection of their interests." },
        ],
      },
      {
        heading: "9. Feedback",
        blocks: [
          { kind: "p", text: "9.1. All suggestions or questions about this Agreement should be sent to the Customer Support Service of the Online Store by telephone: +7-700-6030000 or by e-mail: info@bassar.kz, or by letter to: GARMIN store, 310a Rozybakiev St., Almaty." },
        ],
      },
      {
        heading: "Seller details",
        blocks: [{ kind: "contacts", bin: true }],
      },
    ],
  },

  privacy: {
    title: "Privacy policy",
    description: "Personal data privacy policy of the garmin.kz online store (Bassar Electronics LLP).",
    updated: PRIVACY_UPDATED,
    sections: [
      {
        blocks: [
          { kind: "p", text: "This Personal Data Privacy Policy (the “Privacy Policy”) is a public Agreement concluded between the owner of the Online Store, Bassar Electronics Limited Liability Partnership (ТОО «Бассар Электроникс», the “Seller”), and the Buyer in accordance with Article 387 of the Civil Code of the Republic of Kazakhstan. It is based on the Law of the Republic of Kazakhstan “On Personal Data and Their Protection” and applies to information containing the personal data of Buyers that the online store http://www.garmin.kz (the “Online Store”) may obtain about Buyers while they use the Online Store website." },
        ],
      },
      {
        heading: "1. Definitions",
        blocks: [
          { kind: "p", text: "1.1. Personal data – information relating to an identified or identifiable data subject, recorded on an electronic, paper and/or other tangible medium." },
          { kind: "p", text: "1.2. Non-personal data – information transmitted automatically when the Buyer views advertising blocks and visits pages on which a statistics script is installed: the address of the requested page, cookie information, IP address, browser information, referrer (address of the previous page) and access time." },
          { kind: "p", text: "1.3. Collection of personal data – actions aimed at obtaining personal data." },
          { kind: "p", text: "1.4. Processing of personal data – actions aimed at accumulating, storing, changing, supplementing, using, distributing, anonymising, blocking and destroying personal data." },
          { kind: "p", text: "1.5. Protection of personal data – a set of measures, including legal, organisational and technical ones, taken for the purposes set out in the Law of the Republic of Kazakhstan “On Personal Data and Their Protection”." },
          { kind: "p", text: "1.6. Online Store – the website located on a server in Almaty at the Internet address http://garmin.kz, which presents goods offered to Buyers for placing Orders and the terms of payment and delivery of those Orders." },
          { kind: "p", text: "1.7. Website Services – all services available on the website http://garmin.kz and its subdomains." },
          { kind: "p", text: "1.8. Buyer – a user of the Online Store." },
          { kind: "p", text: "1.9. Seller – Bassar Electronics Limited Liability Partnership (ТОО «Бассар Электроникс»), the owner of the Online Store, BIN 980440003090." },
          { kind: "p", text: "1.10. Cookies are small text files in which the browser records data from websites visited by Buyers. Cookies perform a number of functions: for example, they let the Buyer move efficiently between pages by remembering preferences, and so improve the experience of using the website. They can also help ensure that the advertising the Buyer sees online matches the Buyer’s interests. Without cookies it would not be possible to buy anything in the Online Store at all, since the whole shopping cart relies on data saved in these files. For example, if the Buyer chooses a product, puts it in the cart and goes to another page, the product would simply not stay in the cart." },
          { kind: "p", text: "1.11. IP address – a unique network address of a node in a computer network built on the IP protocol, which makes it possible to determine the Buyer’s location. The Online Store does not track location more precisely than the city and region." },
        ],
      },
      {
        heading: "2. Subject of the Privacy Policy",
        blocks: [
          { kind: "p", text: "2.1. This Privacy Policy sets out the Seller’s obligations not to disclose, and to ensure the confidentiality of, the personal data that the Buyer provides at the Seller’s request when registering on the Online Store website and/or placing an order to purchase goods." },
          { kind: "p", text: "2.2. The personal data permitted for processing under this Privacy Policy are provided by the Buyer by filling in the registration form on the Online Store website and include the following information:" },
          { kind: "p", text: "2.2.1. the Buyer’s surname, first name and patronymic (the patronymic is optional);" },
          { kind: "p", text: "2.2.2. the Buyer’s contact telephone number;" },
          { kind: "p", text: "2.2.3. e-mail address;" },
          { kind: "p", text: "2.2.4. the delivery address for the Goods." },
          { kind: "p", text: "2.3. Any other personal information not mentioned above (purchase history, browsers and operating systems used, etc.) is also subject to secure storage and non-disclosure, except in the cases provided for in clauses 4.3.2 and 4.4 of this Privacy Policy." },
        ],
      },
      {
        heading: "3. Purposes of collecting and processing Buyers’ personal data",
        blocks: [
          { kind: "p", text: "3.1. The Seller collects, processes and stores only the personal data necessary to provide the Services and/or for the Buyer to purchase Goods from the Online Store catalogue." },
          { kind: "p", text: "3.2. The Seller uses the Buyer’s personal data for the following purposes:" },
          { kind: "p", text: "3.2.1. identifying the Buyer to place an order and/or conclude a contract of sale;" },
          { kind: "p", text: "3.2.2. processing and receiving payments from the Buyer;" },
          { kind: "p", text: "3.2.3. delivering goods to the Buyer;" },
          { kind: "p", text: "3.2.4. providing the Buyer with effective customer support;" },
          { kind: "p", text: "3.2.5. providing the Buyer with personalised Services;" },
          { kind: "p", text: "3.2.6. communicating with the Buyer, including sending notifications, requests and information about the use of the Services and the provision of services, and processing the Buyer’s requests and applications;" },
          { kind: "p", text: "3.2.7. improving the quality and ease of use of the Services and developing new Services;" },
          { kind: "p", text: "3.2.8. informing the Buyer about events and promotions;" },
          { kind: "p", text: "3.2.9. carrying out statistical and other research based on non-personal data and optimising advertising messages." },
          { kind: "p", text: "3.3. The Seller is not responsible for information that the Buyer makes publicly available on the website." },
          { kind: "p", text: "3.4. The Seller is not liable for losses the Buyer may incur because the Buyer’s login and password have become known to a third party." },
        ],
      },
      {
        heading: "4. Rights and obligations of the parties",
        blocks: [
          { kind: "p", text: "4.1. The Buyer must:" },
          { kind: "p", text: "4.1.1. provide the personal data necessary to use the Online Store;" },
          { kind: "p", text: "4.1.2. change or supplement the information provided if it is found to be incorrect while using the Online Store." },
          { kind: "p", text: "4.2. The Buyer has the right:" },
          { kind: "p", text: "4.2.1. to access and edit their personal data at any time through the web interface provided as part of the services." },
          { kind: "p", text: "4.3. The Seller must:" },
          { kind: "p", text: "4.3.1. use the information obtained only for the purposes set out in section 3 of this Privacy Policy;" },
          { kind: "p", text: "4.3.2. keep confidential information secret and not disclose the personal data provided without the Buyer’s prior written permission, except for transferring data to fulfil the Buyer’s order (to courier services, postal organisations, banks, etc.) and to authorised state bodies of the Republic of Kazakhstan in the manner established by the laws of the Republic of Kazakhstan;" },
          { kind: "p", text: "4.3.3. take precautions to protect the confidentiality of the Buyer’s personal data in the manner usually used to protect information of this kind." },
          { kind: "p", text: "4.4. The Seller has the right to give third parties access to collect and analyse Buyers’ non-personal data for statistics and the optimisation of advertising messages. The use of non-personal data by third parties is governed by their own privacy policies, and the Online Store is not responsible for such use." },
        ],
      },
      {
        heading: "5. Other terms",
        blocks: [
          { kind: "p", text: "5.1. The Buyer’s use of the Online Store means the Buyer’s unconditional consent to this Privacy Policy and to the terms on which the Seller processes the Buyer’s personal data." },
          { kind: "p", text: "5.2. If the Buyer does not agree with the terms of the Privacy Policy, the Buyer must stop using the Website and the Online Store." },
          { kind: "p", text: "5.3. This Privacy Policy applies only to the Online Store website http://www.garmin.kz and its subdomains. The Online Store is not responsible for third-party websites that the Buyer may reach through links available on the Online Store website." },
          { kind: "p", text: "5.4. Owing to the way the information is obtained, the Seller does not verify the accuracy of the personal data provided by the Buyer and does not check whether they are up to date. However, the Seller assumes that the Buyer provides accurate personal data and keeps them up to date. The Buyer bears full responsibility, including any consequences, for providing inaccurate or outdated personal data." },
          { kind: "p", text: "5.5. Disabling cookies may make it impossible to access parts of the Online Store website that require signing in." },
          { kind: "p", text: "5.6. The Online Store collects statistics on the IP addresses of its Buyers. This information is used to identify and solve technical problems and to check the lawfulness of financial payments." },
          { kind: "p", text: "5.7. The current laws of the Republic of Kazakhstan apply to this Privacy Policy and to the relations between the Buyer and the Seller." },
          { kind: "p", text: "5.8. The Seller reserves the right to amend this Privacy Policy unilaterally to further improve the security system in accordance with the current laws of the Republic of Kazakhstan." },
          { kind: "p", text: "5.9. All suggestions or questions about this Privacy Policy should be sent to: 310a Rozybakiev St., Almaty, Republic of Kazakhstan; tel.: +7-700-6030000; e-mail: info@bassar.kz." },
          { kind: "p", text: "5.10. The Seller is not liable for the actions of third parties who gain access to information about the Buyer through the use of the Internet, or for the consequences of using information that is available to any Internet user." },
        ],
      },
      {
        heading: "Seller details",
        blocks: [{ kind: "contacts", bin: true }],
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
