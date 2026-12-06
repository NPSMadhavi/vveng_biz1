const small = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const tens = "zero ten twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
function words(n:number):string {
  if (n < 20) return small[n];
  if (n < 100) return tens[Math.floor(n/10)]+(n%10 ? "-"+small[n%10] : "");
  for (const [size,unit] of [[1e12,"trillion"],[1e9,"billion"],[1e6,"million"],[1e3,"thousand"],[100,"hundred"]] as const) {
    if (n>=size) return words(Math.floor(n/size))+" "+unit+(n%size ? " "+words(n%size) : "");
  }
  return String(n);
}
export function speakCurrency(text:string) {
  return text.replace(/(?:\bSGD|S\$)\s*(-?)(\d[\d,]*)(?:\.(\d{1,2}))?(?!\d)/gi,
    (raw, sign, integer, decimal="")=>{
      const dollars=Number(integer.replaceAll(",",""));
      if (!Number.isSafeInteger(dollars)) return raw;
      const cents=Number(decimal.padEnd(2,"0"));
      return (sign ? "minus " : "")+words(dollars)+" Singapore dollar"+(dollars===1?"":"s")+
        (cents ? " and "+words(cents)+" cent"+(cents===1?"":"s") : "");
    });
}
export function currencyEcho(text:string,last:string) {
  return /\b(?:Singapore dollars?|SGD)\b/i.test(last) &&
    /^(?:singapore\s+dollars?|dollars?|sgd|cents?)[.!? ]*$/i.test(text.trim());
}
