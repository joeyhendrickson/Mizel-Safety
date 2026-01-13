// src/app/layout.tsx

import type { Metadata } from "next";
import { Lato } from "next/font/google";
import "./globals.css";
import { CartProvider } from "@/context/CartContext";
import { ChatbotProvider } from "@/context/ChatbotContext";
import Navbar from "@/components/Navbar";
import Chatbot from "@/components/Chatbot";
import PageViewTracker from "@/components/PageViewTracker";
import OrganizationSchema from "@/components/SEO/OrganizationSchema";
import WebSiteSchema from "@/components/SEO/WebSiteSchema";

const lato = Lato({ 
  subsets: ["latin"],
  weight: ['300', '400', '700', '900']
});

export const metadata: Metadata = {
  title: "Mizel Safety Consulting - Safety Training Platform",
  description: "Professional OSHA safety training courses for your team. Digital and on-site training options available.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en">
      <body className={`${lato.className} bg-gray-50 text-gray-900`}>
        {/* SEO Structured Data */}
        <div style={{ display: 'none' }}>
          <OrganizationSchema />
          <WebSiteSchema />
        </div>
        <CartProvider>
          <ChatbotProvider>
            <PageViewTracker />
            <Navbar />
            <main>{children}</main>
            <Chatbot />
          </ChatbotProvider>
        </CartProvider>
      </body>
    </html>
  )
}