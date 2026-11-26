import { useEffect, useState } from 'react'
import CompleteLook from './components/CompleteLook.jsx'
import CollectionCard from './components/CollectionCard.jsx'
import EditorialBanner from './components/EditorialBanner.jsx'
import HeroSection from './components/HeroSection.jsx'
import Newsletter from './components/Newsletter.jsx'
import ProductSection from './components/ProductSection.jsx'
import SectionHeading from './components/SectionHeading.jsx'
import {
  bestSellers,
  featuredMen,
  featuredWomen,
  newArrivals,
} from './data/demoProducts.js'
import { getCatalogProducts } from './services/catalogApi.js'
import './App.css'

function App() {
  const [catalogueState, setCatalogueState] = useState({
    products: [],
    error: null,
  })

  useEffect(() => {
    const controller = new AbortController()
    getCatalogProducts({ page: 1, limit: 12, sort: 'newest' }, { signal: controller.signal })
      .then(({ items }) => setCatalogueState({ products: items, error: null }))
      .catch((error) => {
        if (error?.name !== 'AbortError') {
          setCatalogueState({ products: [], error })
        }
      })
    return () => controller.abort()
  }, [])

  const liveProducts = catalogueState.products
  const hasLiveProducts = liveProducts.length > 0

  return (
    <main className="home-page">
      <HeroSection />

      <section className="section-shell collections-section" id="collections">
        <SectionHeading
          eyebrow="A wardrobe, considered"
          title="Find your own kind of classic."
          description="Easy pieces, thoughtful details, and the freedom to make them your own."
        />
        <div className="collection-grid">
          <CollectionCard
            title="For her"
            description="Soft lines. Strong point of view."
            image="https://images.unsplash.com/photo-1515886657613-9f3515b0c78f?auto=format&fit=crop&w=1200&q=85"
            imageAlt="Model in a relaxed, contemporary outfit"
            href="/women"
            label="Women’s collection"
          />
          <CollectionCard
            title="For him"
            description="Everyday layers, made considered."
            image="https://images.unsplash.com/photo-1617137968427-85924c800a22?auto=format&fit=crop&w=1200&q=85"
            imageAlt="Model wearing a modern tailored look"
            href="/men"
            label="Men’s collection"
          />
        </div>
      </section>

      <ProductSection
        id="featured"
        eyebrow="The Rivelune edit"
        title="Pieces to come back to."
        description={hasLiveProducts
          ? 'Discover the latest pieces from the RIVELUNE collection.'
          : 'A first look at easy-to-wear shapes from our illustrative demo collection.'}
        groups={hasLiveProducts ? [{
          id: 'live-featured',
          title: 'The collection',
          products: liveProducts.slice(0, 4),
        }] : [
          {
            id: 'women-featured',
            title: 'The women’s edit',
            products: featuredWomen,
          },
          {
            id: 'men-featured',
            title: 'The men’s edit',
            products: featuredMen,
          },
        ]}
      />

      <EditorialBanner />

      <ProductSection
        id="new-arrivals"
        eyebrow="Just in"
        title="A fresh point of view."
        description={hasLiveProducts
          ? 'Recently added pieces from the live collection.'
          : 'New-season ideas from our illustrative demo collection.'}
        products={hasLiveProducts ? liveProducts.slice(0, 4) : newArrivals}
      />

      <ProductSection
        id="best-sellers"
        eyebrow="The most-loved edit"
        title="Good things, on repeat."
        description="Familiar favourites, shown here as illustrative demo products."
        products={bestSellers}
        tone="soft"
      />

      <CompleteLook products={hasLiveProducts ? liveProducts.slice(0, 3) : undefined} />
      {catalogueState.error && (
        <p className="section-shell" role="status">
          Live product highlights could not be loaded. The homepage is showing illustrative preview content.
        </p>
      )}
      <Newsletter />
    </main>
  )
}

export default App
