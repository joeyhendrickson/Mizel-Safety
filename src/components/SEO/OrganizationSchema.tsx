export default function OrganizationSchema() {
  const schema = {
    "@context": "https://schema.org",
    "@type": "Organization",
    "name": "Mizel Safety Consulting",
    "url": "https://mizelconsulting.com", // Update with actual domain
    "logo": "https://mizelconsulting.com/logo.png", // Update with actual logo URL
    "description": "Professional OSHA safety training courses for your team. Digital and on-site training options available.",
    "contactPoint": {
      "@type": "ContactPoint",
      "contactType": "Customer Service",
      "email": "info@mizelconsulting.com" // Update with actual email
    },
    "sameAs": [
      // Add social media URLs if available
      // "https://www.facebook.com/mizelconsulting",
      // "https://www.linkedin.com/company/mizelconsulting",
      // "https://twitter.com/mizelconsulting"
    ],
    "address": {
      "@type": "PostalAddress",
      "addressCountry": "US"
      // Add more address details if needed
    }
  }

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(schema) }}
    />
  )
}
