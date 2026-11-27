// 404：链接失效（分享链接重新生成过、询价单换过工厂）或者打错地址时，由看山家装引导返回首页。
import { Kanshan } from "@/components/home/Kanshan";

export default function NotFound() {
  return (
    <main className="studio-loading not-found">
      <Kanshan mood="idle" size={160} alt="看山家装" />
      <h1>这个页面找不到了 · Page not found</h1>
      <p>链接可能已经失效（分享链接被重新生成、询价单已更新），或者地址输错了。<br />The link may have expired or been replaced, or the address is mistyped.</p>
      <a className="btn-pill primary" href="/">回到我的房屋 · Back to my homes</a>
    </main>
  );
}
