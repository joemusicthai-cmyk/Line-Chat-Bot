import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Fortis Musical LINE Bot",
  description: "Webhook service สำหรับตอบลูกค้าร้าน Fortis Musical ผ่าน LINE",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="th">
      <body>{children}</body>
    </html>
  );
}
