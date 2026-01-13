interface ArticleSchemaProps {
  title: string
  description: string
  image?: string
  authorName: string
  publishedDate: string
  modifiedDate?: string
  url: string
  category?: string
}

export default function ArticleSchema({
  title,
  description,
  image,
  authorName,
  publishedDate,
  modifiedDate,
  url,
  category
}: ArticleSchemaProps) {
  const schema = {
    "@context": "https://schema.org",
    "@type": "Article",
    "headline": title,
    "description": description,
    "image": image ? [image] : undefined,
    "author": {
      "@type": "Person",
      "name": authorName
    },
    "publisher": {
      "@type": "Organization",
      "name": "Mizel Safety Consulting",
      "logo": {
        "@type": "ImageObject",
        "url": "https://mizelconsulting.com/logo.png" // Update with actual logo URL
      }
    },
    "datePublished": publishedDate,
    "dateModified": modifiedDate || publishedDate,
    "mainEntityOfPage": {
      "@type": "WebPage",
      "@id": url
    },
    "articleSection": category || "Safety Training",
    "inLanguage": "en-US"
  }

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(schema) }}
    />
  )
}
