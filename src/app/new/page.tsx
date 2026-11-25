import { redirect } from "next/navigation";

/** Convenience shortcut route: redirect /new -> /homes/new. */
export default function NewHomeRedirectPage() {
  redirect("/homes/new");
}
