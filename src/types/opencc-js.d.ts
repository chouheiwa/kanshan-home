// opencc-js 没有自带类型，这里只声明 scripts/fill-hant.ts 用到的部分
declare module "opencc-js" {
  export function Converter(options: { from: string; to: string }): (text: string) => string;
}
