// this file converts the customer's money currencies to smallest currency unit like 25.50 converts to 2550
function parseAmount(value) {
  const s = String(value).trim(); // we transform to value to string because we cannot make any converts in integer number so we have to change from integer to string to make any process
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null; // it checkks the value of the format with regular expression (Regex)
  const [whole, frac = ""] = s.split("."); // it seperates the numbers like integers and decimal numbers
  const minor = Number(whole) * 100 + Number(frac.padEnd(2, "0")); // it converst the currency to smallest currency. It converts the number likedecimal if the format doesn't compatible it will return empty string
  return Number.isSafeInteger(minor) && minor > 0 ? minor : null;
}

function formatMinor(minor) {
  // this function return the nnumber from smallest currency to normal money currency like 2550 to 25.50
  const sign = minor < 0 ? "-" : "";
  const abs = Math.abs(minor);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(
    2,
    "0"
  )}`;
}

function rateToE4(x) {
  return Math.round(Number(x) * 10000);
} // Converts the exhange rate to an integer with 4 decimal places of accuracy
function formatE4(e4) {
  return (e4 / 10000).toFixed(4);
} // divides the 10000 to get normal currency like 4.25 to 4.2500

function plnForForeign(foreignMinor, rateE4) {
  // it calucaltes the foreign currency to pln
  return Math.round((foreignMinor * rateE4) / 10000);
}

module.exports = {
  parseAmount,
  formatMinor,
  rateToE4,
  formatE4,
  plnForForeign,
};
