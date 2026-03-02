'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useChatbot } from '@/context/ChatbotContext';

interface FAQItem {
  question: string;
  answer: string;
  category: string;
}

type Course = {
  id: string
  title: string
  description: string
  short_description: string
  category: string
  subcategory: string
  duration_hours: number
  price: number
  certification_type: string
  difficulty_level: string
  delivery_method: string[]
  featured_image_url: string
  slug: string
  wordpressUrl?: string
  enrollment_count: number
  view_count: number
}

const faqData: FAQItem[] = [
  {
    question: "What OSHA training courses do you offer?",
    answer: "We offer comprehensive OSHA training courses including OSHA 10-hour and 30-hour construction and general industry courses, HAZWOPER training, confined space entry, fall protection, and many other specialized safety programs.",
    category: "General"
  },
  {
    question: "How long does it take to complete a course?",
    answer: "Course duration varies by program. OSHA 10-hour courses typically take 10 hours, OSHA 30-hour courses take 30 hours. Most courses can be completed at your own pace within 180 days of enrollment.",
    category: "Training Timeline"
  },
  {
    question: "Do your courses meet and exceed OSHA training requirements?",
    answer: "Yes, our courses meet and exceed OSHA training requirements. All our OSHA training courses are developed in accordance with OSHA standards and are delivered by authorized OSHA outreach trainers. Upon successful completion, you'll receive an official OSHA completion card.",
    category: "Certification"
  },
  {
    question: "Can I take courses online?",
    answer: "Yes! We offer both online and on-site training options. Our online courses are interactive, self-paced, and include multimedia content, quizzes, and final exams to ensure comprehensive learning.",
    category: "Training Methods"
  },
  {
    question: "What is the cost of OSHA training?",
    answer: "Course prices vary depending on the program. OSHA 10-hour courses start at $89, OSHA 30-hour courses start at $189. We also offer group discounts for companies training multiple employees.",
    category: "Pricing"
  },
  {
    question: "Do you offer HAZWOPER training?",
    answer: "Yes, we provide comprehensive HAZWOPER training programs including 40-hour initial training, 8-hour refresher courses, and specialized training for emergency response personnel.",
    category: "Specialized Training"
  },
  {
    question: "What if I fail the final exam?",
    answer: "If you don't pass the final exam on your first attempt, you can retake it up to two additional times at no extra cost. Our courses are designed to help you succeed.",
    category: "Course Content"
  },
  {
    question: "How quickly will I receive my certificate?",
    answer: "For online courses, you'll receive your completion certificate immediately after passing the final exam. For on-site training, certificates are typically issued within 5-7 business days.",
    category: "Training Timeline"
  },
  {
    question: "Do you offer training in languages other than English?",
    answer: "Currently, our courses are available in English. However, we can arrange for interpreters for on-site training sessions if needed. Please contact us to discuss your specific language requirements.",
    category: "Language Options"
  },
  {
    question: "What industries do you serve?",
    answer: "We serve a wide range of industries including construction, manufacturing, healthcare, oil and gas, chemical processing, and general industry. Our training programs are tailored to meet specific industry requirements.",
    category: "Industries"
  },
  {
    question: "Can you provide training at our facility?",
    answer: "Yes, we offer on-site training at your facility. This is ideal for companies that need to train multiple employees or want customized training content. Contact us for pricing and scheduling.",
    category: "Training Methods"
  },
  {
    question: "What support do you provide during training?",
    answer: "We provide comprehensive support including technical assistance, instructor support via email and phone, and access to additional learning resources. Our team is committed to your success.",
    category: "Support"
  },
  {
    question: "Are there prerequisites for OSHA courses?",
    answer: "Most OSHA courses don't have prerequisites. However, some specialized courses like HAZWOPER may require basic safety knowledge. Course descriptions will indicate any prerequisites.",
    category: "Training Levels"
  },
  {
    question: "How often do I need to renew my OSHA certification?",
    answer: "OSHA completion cards don't expire, but we recommend refresher training every 3-5 years to stay current with regulations and best practices. Some employers may require more frequent updates.",
    category: "Certification"
  },
  {
    question: "Do you offer group training discounts?",
    answer: "Yes, we offer significant discounts for group training. Discounts increase with the number of participants. Contact us for a custom quote based on your group size and training needs.",
    category: "Group Training"
  },
  {
    question: "What payment methods do you accept?",
    answer: "We accept all major credit cards, PayPal, and can arrange invoicing for corporate accounts. Payment is due before course access is granted.",
    category: "Pricing"
  },
  {
    question: "Can I get a refund if I'm not satisfied?",
    answer: "We offer a 30-day money-back guarantee for all our training courses. If you're not completely satisfied, contact us within 30 days for a full refund.",
    category: "Support"
  },
  {
    question: "Do you offer continuing education credits?",
    answer: "Yes, many of our courses qualify for continuing education credits. Specific credit information is provided with each course description.",
    category: "Certification"
  },
  {
    question: "How do I access my course materials?",
    answer: "Once enrolled, you'll receive login credentials to access your course materials through our secure learning management system. You can access materials 24/7 from any device.",
    category: "Course Content"
  },
  {
    question: "What if I have technical issues during training?",
    answer: "Our technical support team is available Monday through Friday, 8 AM to 6 PM EST. You can reach us via phone, email, or live chat for immediate assistance.",
    category: "Support"
  }
];

export default function FAQPage() {
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [showConsultationForm, setShowConsultationForm] = useState(false);
  const [showContactForm, setShowContactForm] = useState(false);
  const [consultationForm, setConsultationForm] = useState({
    name: '',
    email: '',
    company: '',
    trainingNeeds: '',
  });
  const [contactForm, setContactForm] = useState({
    name: '',
    email: '',
    message: ''
  });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [courses, setCourses] = useState<Course[]>([]);
  const [coursesError, setCoursesError] = useState<string | null>(null);
  
  const { setIsChatbotOpen, setChatbotMode } = useChatbot();

  // Set canonical URL for FAQ page
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const baseUrl = window.location.origin
      const canonicalUrl = `${baseUrl}/faq`
      let canonicalLink = document.querySelector('link[rel="canonical"]')
      if (!canonicalLink) {
        canonicalLink = document.createElement('link')
        canonicalLink.setAttribute('rel', 'canonical')
        document.head.appendChild(canonicalLink)
      }
      canonicalLink.setAttribute('href', canonicalUrl)
    }
  }, [])

  useEffect(() => {
    fetchCourses();
  }, []);

  const fetchCourses = async () => {
    try {
      const response = await fetch('/api/wordpress-courses');
      
      if (!response.ok) {
        throw new Error(`Failed to fetch courses: ${response.status}`);
      }

      const result = await response.json();
      
      if (result.success && result.courses) {
        setCourses(result.courses);
        setCoursesError(null);
      } else {
        throw new Error(result.message || 'Failed to fetch courses');
      }
    } catch (err: any) {
      console.error('Error fetching courses from WordPress:', err);
      setCoursesError('Failed to load courses. Please try again later.');
      setCourses([]);
    }
  };

  const handleCategoryChange = (category: string) => {
    setSelectedCategory(category);
  };

  const filteredFAQs = selectedCategory === 'All' 
    ? faqData 
    : faqData.filter(faq => faq.category === selectedCategory);

  const handleConsultationSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setIsSubmitting(true);
      console.log('Consultation form submitted:', consultationForm);
      
      // Here you would typically send the form data to your backend
      alert('Consultation request sent successfully! Our CEO, Kris Mizel, will get back to you soon.');
      
      // Reset form
      setConsultationForm({ name: '', email: '', company: '', trainingNeeds: '' });
      setShowConsultationForm(false);
    } catch (error) {
      console.error('Consultation form error:', error);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleContactSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setIsSubmitting(true);
      console.log('Contact form submitted:', contactForm);
      
      // Here you would typically send the form data to your backend
      alert('Message sent successfully! Our CEO, Kris Mizel, will get back to you soon.');
      
      // Reset form
      setContactForm({ name: '', email: '', message: '' });
      setShowContactForm(false);
    } catch (error) {
      console.error('Contact form error:', error);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <div className="bg-white py-16">
        <div className="container mx-auto px-4 text-center">
          <h1 className="text-8xl md:text-10xl font-bold text-gray-900 mb-6 title-black">
            Frequently Asked Questions
          </h1>
        </div>
      </div>

      {/* FAQ Content */}
      <div className="py-16">
        <div className="container mx-auto px-4">
          <div className="max-w-4xl mx-auto">
            {/* Category Filter */}
            <div className="mb-12">
              <div className="flex flex-wrap gap-2 justify-center">
                <button
                  onClick={() => handleCategoryChange('All')}
                  className={`px-4 py-2 rounded-full text-sm font-medium transition-colors ${
                    selectedCategory === 'All'
                      ? 'bg-blue-600 text-white'
                      : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                  }`}
                >
                  All
                </button>
                {['General', 'Training Levels', 'Certification', 'Training Methods', 'Specialized Training', 'Pricing', 'Course Content', 'Training Timeline', 'Industries', 'Language Options', 'Support', 'Group Training'].map((category) => (
                  <button
                    key={category}
                    onClick={() => handleCategoryChange(category)}
                    className={`px-4 py-2 rounded-full text-sm font-medium transition-colors ${
                      selectedCategory === category
                        ? 'bg-blue-600 text-white'
                        : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                    }`}
                  >
                    {category}
                  </button>
                ))}
              </div>
            </div>

            {/* FAQ Items */}
            <div className="space-y-6">
              {filteredFAQs.map((faq, index) => (
                <div key={index} className="bg-white rounded-lg shadow-sm border border-gray-200 p-6">
                  <div className="flex items-start space-x-4">
                    <div className="flex-shrink-0">
                      <div className="w-8 h-8 bg-blue-600 rounded-full flex items-center justify-center">
                        <span className="text-white text-sm font-bold">Q</span>
                      </div>
                    </div>
                    <div className="flex-1">
                      <h3 className="text-lg font-semibold text-gray-900 mb-2">
                        {faq.question}
                      </h3>
                      <p className="text-gray-600 mb-3">
                        {faq.answer}
                      </p>
                      <span className="inline-block px-2 py-1 bg-gray-100 text-gray-600 text-xs rounded-full">
                        {faq.category}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Still Have Questions */}
            <div className="mt-16 text-center">
              <h2 className="text-3xl font-bold text-gray-900 mb-4">
                Still Have Questions?
              </h2>
              <p className="text-lg text-gray-600 mb-8">
                Get personalized guidance on certification requirements and training options.
              </p>
              
              <div className="flex flex-col sm:flex-row gap-4 justify-center">
                <button
                  onClick={() => setShowConsultationForm(!showConsultationForm)}
                  className="bg-blue-600 text-white font-semibold py-3 px-8 rounded-lg hover:bg-blue-700 transition-colors flex items-center justify-center gap-2"
                >
                  <span>Request Training Consultation</span>
                  <svg 
                    className={`w-4 h-4 transition-transform duration-200 ${showConsultationForm ? 'rotate-180' : ''}`} 
                    fill="none" 
                    stroke="currentColor" 
                    viewBox="0 0 24 24"
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                  </svg>
                </button>
                <button
                  onClick={() => setShowContactForm(!showContactForm)}
                  className="bg-transparent border-2 border-blue-600 text-blue-600 font-semibold py-3 px-8 rounded-lg hover:bg-blue-600 hover:text-white transition-colors flex items-center justify-center gap-2"
                >
                  <span>Contact Us</span>
                  <svg 
                    className={`w-4 h-4 transition-transform duration-200 ${showContactForm ? 'rotate-180' : ''}`} 
                    fill="none" 
                    stroke="currentColor" 
                    viewBox="0 0 24 24"
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                  </svg>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Request Training Consultation Form */}
      {showConsultationForm && (
        <section className="transition-all duration-500 ease-in-out opacity-100 py-16">
          <div className="container mx-auto px-4">
            <div className="bg-white rounded-xl shadow-lg border border-gray-200 p-8">
              <div className="text-center mb-6">
                <h3 className="text-3xl md:text-4xl font-semibold text-gray-900 mb-2">
                  Request Training Consultation
                </h3>
                <p className="text-gray-600 text-2xl">
                  Get personalized guidance on certification requirements and training options from our CEO, Kris Mizel.
                </p>
              </div>
              
              <form onSubmit={handleConsultationSubmit} className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="consultation-name" className="block text-xl font-medium text-gray-700 mb-2">
                      Full Name *
                    </label>
                    <input
                      type="text"
                      id="consultation-name"
                      required
                      value={consultationForm.name}
                      onChange={(e) => setConsultationForm({...consultationForm, name: e.target.value})}
                      className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                    />
                  </div>
                  <div>
                    <label htmlFor="consultation-email" className="block text-xl font-medium text-gray-700 mb-2">
                      Email Address *
                    </label>
                    <input
                      type="email"
                      id="consultation-email"
                      required
                      value={consultationForm.email}
                      onChange={(e) => setConsultationForm({...consultationForm, email: e.target.value})}
                      className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                    />
                  </div>
                </div>
                
                <div>
                  <label htmlFor="consultation-company" className="block text-xl font-medium text-gray-700 mb-2">
                    Company Name
                  </label>
                  <input
                    type="text"
                    id="consultation-company"
                    value={consultationForm.company}
                    onChange={(e) => setConsultationForm({...consultationForm, company: e.target.value})}
                    className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  />
                </div>
                
                <div>
                  <label htmlFor="consultation-training-needs" className="block text-xl font-medium text-gray-700 mb-2">
                    Training Needs *
                  </label>
                  <textarea
                    id="consultation-training-needs"
                    required
                    rows={4}
                    value={consultationForm.trainingNeeds}
                    onChange={(e) => setConsultationForm({...consultationForm, trainingNeeds: e.target.value})}
                    placeholder="Please describe your training requirements, number of employees, timeline, and any specific compliance needs..."
                    className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent resize-none text-xl"
                  />
                </div>
                
                <div className="flex flex-col sm:flex-row gap-4 justify-center items-center">
                  <button
                    type="submit"
                    disabled={isSubmitting || !consultationForm.name || !consultationForm.email || !consultationForm.trainingNeeds}
                    className="w-full sm:w-auto bg-blue-600 text-white font-semibold py-3 px-8 rounded-lg hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors flex items-center justify-center gap-2"
                  >
                    {isSubmitting ? (
                      <>
                        <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                        Submitting...
                      </>
                    ) : (
                      'Send Request'
                    )}
                  </button>
                  
                  <button
                    type="button"
                    onClick={() => setShowConsultationForm(false)}
                    className="w-full sm:w-auto px-6 py-3 text-gray-600 hover:text-gray-800 transition-colors border border-gray-300 rounded-lg hover:bg-gray-50"
                  >
                    Close
                  </button>
                </div>
              </form>
            </div>
          </div>
        </section>
      )}

      {/* Contact Form */}
      {showContactForm && (
        <section className="transition-all duration-500 ease-in-out opacity-100 py-16">
          <div className="container mx-auto px-4">
            <div className="bg-white rounded-xl shadow-lg border border-gray-200 p-8">
              <div className="text-center mb-6">
                <h3 className="text-3xl md:text-4xl font-semibold text-gray-900 mb-2">
                  Contact Us
                </h3>
                <p className="text-gray-600 text-2xl">
                  Complete the form with a message and our CEO, Kris Mizel, will get back to you as soon as possible.
                </p>
              </div>
              
              <form onSubmit={handleContactSubmit} className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="contact-name" className="block text-xl font-medium text-gray-700 mb-2">
                      Full Name *
                    </label>
                    <input
                      type="text"
                      id="contact-name"
                      required
                      value={contactForm.name}
                      onChange={(e) => setContactForm({...contactForm, name: e.target.value})}
                      className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                    />
                  </div>
                  <div>
                    <label htmlFor="contact-email" className="block text-xl font-medium text-gray-700 mb-2">
                      Email Address *
                    </label>
                    <input
                      type="email"
                      id="contact-email"
                      required
                      value={contactForm.email}
                      onChange={(e) => setContactForm({...contactForm, email: e.target.value})}
                      className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                    />
                  </div>
                </div>
                
                <div>
                  <label htmlFor="contact-message" className="block text-xl font-medium text-gray-700 mb-2">
                    Message *
                  </label>
                  <textarea
                    id="contact-message"
                    required
                    rows={6}
                    value={contactForm.message}
                    onChange={(e) => setContactForm({...contactForm, message: e.target.value})}
                    placeholder="Tell us about your safety training needs, questions, or how we can help..."
                    className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent resize-none text-xl"
                  />
                </div>
                
                <div className="flex flex-col sm:flex-row gap-4 justify-center items-center">
                  <button
                    type="submit"
                    disabled={isSubmitting || !contactForm.name || !contactForm.email || !contactForm.message}
                    className="w-full sm:w-auto bg-blue-600 text-white font-semibold py-3 px-8 rounded-lg hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors flex items-center justify-center gap-2"
                  >
                    {isSubmitting ? (
                      <>
                        <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                        Sending...
                      </>
                    ) : (
                      'Send Message'
                    )}
                  </button>
                  
                  <button
                    type="button"
                    onClick={() => setShowContactForm(false)}
                    className="w-full sm:w-auto px-6 py-3 text-gray-600 hover:text-gray-800 transition-colors border border-gray-300 rounded-lg hover:bg-gray-50"
                  >
                    Close
                  </button>
                </div>
              </form>
            </div>
          </div>
        </section>
      )}

      {/* Popular Training Courses */}
      <section className="py-16 bg-white">
        <div className="container mx-auto px-4">
          <div className="text-center mb-12">
            <h2 className="text-4xl font-bold text-gray-900 mb-4">Popular Training Courses</h2>
            <p className="text-lg text-gray-600 max-w-2xl mx-auto">
              Our most popular courses designed to meet your compliance requirements.
            </p>
          </div>
          
          {coursesError ? (
            <div className="text-center py-12">
              <p className="text-red-600 mb-4">Something went wrong! We're sorry, but something unexpected happened. Try again</p>
              <button 
                onClick={fetchCourses}
                className="bg-blue-600 text-white px-6 py-2 rounded-lg hover:bg-blue-700 transition-colors"
              >
                Retry
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
              {courses.map((course) => (
                <div key={course.id} className="bg-white rounded-xl shadow-lg border border-gray-200 overflow-hidden hover:shadow-xl transition-shadow duration-300">
                  {course.featured_image_url && (
                    <div className="h-48 bg-cover bg-center" style={{ backgroundImage: `url(${course.featured_image_url})` }}></div>
                  )}
                  <div className="p-6">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-sm font-medium text-blue-600 bg-blue-100 px-2 py-1 rounded-full">
                        {course.category}
                      </span>
                      {course.enrollment_count > 100 && (
                        <span className="text-sm font-medium text-green-600 bg-green-100 px-2 py-1 rounded-full">
                          Popular
                        </span>
                      )}
                    </div>
                    <h3 className="text-xl font-bold text-gray-900 mb-2">{course.title}</h3>
                    <p className="text-sm text-gray-600 mb-4">{course.short_description}</p>
                    <div className="flex items-center justify-between mb-4">
                      <div className="text-2xl font-bold text-gray-900">${course.price}</div>
                      <div className="text-sm text-gray-500">
                        {course.duration_hours}h • {course.certification_type}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2 mb-4">
                      {course.delivery_method.map((method, index) => (
                        <span key={index} className="text-xs font-medium text-gray-600 bg-gray-100 px-2 py-1 rounded-full">
                          {method}
                        </span>
                      ))}
                    </div>
                    {course.wordpressUrl ? (
                      <a
                        href={course.wordpressUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="block w-full bg-blue-600 text-white text-center font-semibold py-2 px-4 rounded-lg hover:bg-blue-700 transition-colors"
                      >
                        View Course
                      </a>
                    ) : (
                      <Link
                        href={`/course/${course.slug}`}
                        className="block w-full bg-blue-600 text-white text-center font-semibold py-2 px-4 rounded-lg hover:bg-blue-700 transition-colors"
                      >
                        View Course
                      </Link>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* CTA Section */}
      <section className="py-16 bg-blue-600 text-white">
        <div className="container mx-auto px-4 text-center">
          <h2 className="text-4xl font-bold mb-6">
            Ready to Get Started?
          </h2>
          <p className="text-xl mb-8 max-w-3xl mx-auto">
            Join thousands of professionals who trust Mizel Safety Consulting for their safety training needs.
          </p>
          <div className="flex justify-center">
            <button
              onClick={() => {
                setChatbotMode('default');
                setIsChatbotOpen(true);
              }}
              className="bg-white text-blue-600 font-semibold py-3 px-8 rounded-lg hover:bg-gray-100 transition-colors text-xl"
            >
              Connect With Us
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}