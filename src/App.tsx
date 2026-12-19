import { lazy, Suspense } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import QueryProvider from './context/QueryProvider';
import Header from './components/Header';
import Home from './pages/Home';
import Footer from './components/Footer';
import PageLayout from './components/PageLayout';
import { MotionConfig } from 'framer-motion';
import Analytics from './components/Analytics';
import GlassEffects from './components/GlassEffects';
import LoadingSpinner from './components/LoadingSpinner';
import { siteTheme } from './theme';

// Keep the homepage eager; fetch other pages and their CSS only when visited.
// Include PageLayout in each resolved module so its reveal/hash effects run
// after the page content is mounted, including on direct deep links.
const Products = lazy(() => import('./pages/Products').then(({ default: Page }) => ({ default: () => <PageLayout><Page /></PageLayout> })));
const About = lazy(() => import('./pages/About').then(({ default: Page }) => ({ default: () => <PageLayout><Page /></PageLayout> })));
const Contact = lazy(() => import('./pages/Contact').then(({ default: Page }) => ({ default: () => <PageLayout><Page /></PageLayout> })));
const ProductPage = lazy(() => import('./pages/ProductPage').then(({ default: Page }) => ({ default: () => <PageLayout><Page /></PageLayout> })));

function AboutRedirect({ section = '' }: { section?: string }) {
  const { search, hash } = useLocation();
  return <Navigate to={{ pathname: '/about', search, hash: hash || section }} replace />;
}

function App() {
  return (
    <QueryProvider>
      <Router>
        <Analytics />
        <MotionConfig reducedMotion="user">
        <div className="site-shell min-h-screen">
          {siteTheme === 'frosted-glass' && <GlassEffects />}
          <Header />
          <Suspense fallback={<main id="main-content" className="page-content" aria-busy="true"><LoadingSpinner /></main>}>
          <Routes>
            <Route path="/" element={<PageLayout><Home /></PageLayout>} />
            <Route path="/products" element={<Products />} />
            {/* <Route path="/products/:productId" element={<ProductDetail />} /> */}
              <Route path="/products/:productId" element={<ProductPage />} />
            <Route path="/about" element={<About />} />
            <Route path="/company" element={<AboutRedirect />} />
            <Route path="/cocopeat-specs" element={<AboutRedirect section="#cocopeat-expertise" />} />
            <Route path="/cocopeat-spec" element={<AboutRedirect section="#cocopeat-expertise" />} />
            <Route path="/contact" element={<Contact />} /> 
          </Routes>
          </Suspense>
          <Footer />
        </div>
        </MotionConfig>
      </Router>
    </QueryProvider>
  );
}

export default App;
