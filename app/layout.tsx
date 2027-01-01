import type { Metadata } from "next";
import { Inter } from "next/font/google";
import Link from "next/link";
import { getCurrentUser } from "@/lib/auth";
import { signOut } from "./actions";
import "./globals.css";

const inter = Inter({ subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Messline",
  description: "Mess food booking. Plates go down when someone books.",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();

  return (
    <html lang="en">
      <body className={`${inter.className} flex min-h-screen flex-col`}>
        <header className="border-b border-neutral-200 bg-white">
          <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between px-6 py-3">
            <Link href="/" className="font-semibold">
              Messline
            </Link>
            <div className="flex flex-wrap items-center gap-3 gap-y-2 text-sm">
              {user ? (
                <>
                  <span className="flex items-center gap-2">
                    {user.name}
                    <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs text-neutral-600">
                      {user.role.toLowerCase()}
                    </span>
                  </span>
                  {user.role === "STUDENT" && (
                    <>
                      <Link href="/schedule" className="text-neutral-600 hover:text-neutral-900">
                        Schedule
                      </Link>
                      <Link href="/bookings" className="text-neutral-600 hover:text-neutral-900">
                        My bookings
                      </Link>
                      <Link href="/complaints" className="text-neutral-600 hover:text-neutral-900">
                        Complaints
                      </Link>
                    </>
                  )}
                  {user.role === "KITCHEN" && (
                    <>
                      <Link href="/kitchen" className="text-neutral-600 hover:text-neutral-900">
                        Kitchen
                      </Link>
                      <Link href="/kitchen/weekly" className="text-neutral-600 hover:text-neutral-900">
                        Weekly
                      </Link>
                      <Link href="/kitchen/bookings" className="text-neutral-600 hover:text-neutral-900">
                        Bookings
                      </Link>
                      <Link href="/kitchen/reports" className="text-neutral-600 hover:text-neutral-900">
                        Reports
                      </Link>
                      <Link href="/kitchen/prep" className="text-neutral-600 hover:text-neutral-900">
                        Prep
                      </Link>
                      <Link href="/kitchen/quality" className="text-neutral-600 hover:text-neutral-900">
                        Quality
                      </Link>
                    </>
                  )}
                  {user.role === "SECRETARY" && (
                    <>
                      <Link href="/secretary/complaints" className="text-neutral-600 hover:text-neutral-900">
                        Complaints
                      </Link>
                      <Link href="/secretary/reviews" className="text-neutral-600 hover:text-neutral-900">
                        Reviews
                      </Link>
                      <Link href="/kitchen/reports" className="text-neutral-600 hover:text-neutral-900">
                        Reports
                      </Link>
                    </>
                  )}
                  <form action={signOut}>
                    <button type="submit" className="text-neutral-600 hover:text-neutral-900">
                      Sign out
                    </button>
                  </form>
                </>
              ) : (
                <Link href="/login" className="text-neutral-600 hover:text-neutral-900">
                  Sign in
                </Link>
              )}
            </div>
          </div>
        </header>
        <div className="flex-1">{children}</div>
        <footer className="mt-auto border-t border-neutral-200 py-4 text-xs text-neutral-500">
          <div className="mx-auto flex max-w-3xl items-center gap-4 px-6">
            <a
              href="https://github.com/sanjana2505006/Messline"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:underline"
            >
              GitHub
            </a>
            <a
              href="https://github.com/sanjana2505006/Messline/blob/main/docs/rules.md"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:underline"
            >
              Rules
            </a>
            <a
              href="https://github.com/sanjana2505006/Messline/blob/main/CONTRIBUTING.md"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:underline"
            >
              Contributing
            </a>
          </div>
        </footer>
      </body>
    </html>
  );
}
