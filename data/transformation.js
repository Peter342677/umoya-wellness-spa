// The "6-Week Total Body Transformation" package - a flagship bundle
// with lab testing, Zinzino, THINNR, 4 T-Shape 2 sessions and life coaching. Kept separate from
// data/services.js (which drives the auto-generated /services/:slug pages)
// since this has its own dedicated landing page, real advertised pricing,
// and a $100 deposit instead of the site-wide deposit.
module.exports = {
  slug: 'total-body-transformation',
  category: 'Package',
  name: '6-Week Total Body Transformation',
  price: 1895,
  priceFormatted: '$1,895',
  depositAmount: 100,
  depositAmountFormatted: '$100',
  includes: [
    { title: '60 Biomarker Wellness Lab Panel', text: 'A comprehensive look at your hormones, metabolism, inflammation, nutrient levels and overall health.' },
    { title: 'Zinzino Inflammation Correction', text: 'Advanced omega testing and supplementation to balance your essential fatty acids, reduce inflammation and support long-term cellular health.' },
    { title: 'Full Body Scan', text: 'Advanced body composition analysis to track fat, muscle, and progress.' },
    { title: '4 T-Shape 2 Sessions', text: 'Non-invasive body contouring to tighten, tone and reduce stubborn fat.' },
    { title: 'THINNR Weight Loss Program', text: 'A provider-guided, results-driven weight loss program to accelerate fat loss and support long-term maintenance.' },
    { title: 'Weekly Life Coaching Sessions', text: 'Accountability, mindset support and lifestyle coaching for lasting results.' },
  ],
  steps: [
    { label: 'Reset', text: 'Start with your 60 biomarker lab panel and full body scan.' },
    { label: 'Rebalance', text: 'Zinzino omega testing and supplementation alongside the THINNR weight loss program.' },
    { label: 'Reshape', text: 'T-Shape 2 body contouring, supported by weekly life coaching.' },
  ],
  financingNote: 'Financing and payment options: Sunbit, Affirm, all major credit cards, and HFA/HSA.',
};
