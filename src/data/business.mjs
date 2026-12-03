import { businessHours } from "./hours.mjs";

export const business = {
  name: "Utopian Nails",
  legalDisplayName: "Utopian Nails",
  siteUrl: "https://utopiannailsstudio.com",
  locationName: "Phenix Salon Suites of Camp Bowie",
  address: {
    street: "6201 Sunset Dr Suite 650 Studio 104",
    city: "Fort Worth",
    state: "TX",
    postalCode: "76116",
    country: "US",
    formatted: "6201 Sunset Dr Suite 650 Studio 104, Fort Worth, TX 76116",
    directionsDestination: "Utopian Nails, 6201 Sunset Dr Suite 650 Studio 104, Fort Worth, TX 76116",
  },
  phone: {
    display: "+1 (682) 559-4401",
    uri: "+16825594401",
  },
  smsPhone: {
    display: "+1 (844) 826-1357",
    uri: "+18448261357",
  },
  email: "utopiannailsdfw@gmail.com",
  timeZone: businessHours.timeZone,
  sameDayMessage: "Same-day appointments welcome",
  social: {
    facebook: "https://www.facebook.com/utopiannailsspa",
    instagram: "https://instagram.com/utopiannailsstudio",
  },
};

export { businessHours };

export const smsMessages = {
  booking: `Hi! I'd like help booking a nail appointment.\n\nName:\nService:\nPreferred date or timeframe:`,
  sameDay: `Hi! I'd like to come in as soon as possible.\n\nName:\nService:\nHow soon I can arrive:`,
};

const smsLink = (message, separator = "?") => `sms:${business.smsPhone.uri}${separator}body=${encodeURIComponent(message)}`;

export const links = {
  booking: "https://app.squareup.com/appointments/book/v6oi03rl6v98ky/LASGHRSKE2Y0Q/start",
  text: smsLink(smsMessages.booking),
  textIos: smsLink(smsMessages.booking, "&"),
  sameDayText: smsLink(smsMessages.sameDay),
  sameDayTextIos: smsLink(smsMessages.sameDay, "&"),
  call: `tel:${business.phone.uri}`,
  email: `mailto:${business.email}`,
  directions: `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(business.address.directionsDestination)}`,
};
