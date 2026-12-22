const express = require('express');
const router = express.Router();

// Fetch live jobs from Remotive and Arbeitnow
router.get('/', async (req, res) => {
  try {
    const search = (req.query.search || '').toLowerCase();
    const location = (req.query.location || '').toLowerCase();
    const type = (req.query.type || '').toLowerCase();

    let allJobs = [];

    // 1. Remotive API
    try {
      const remotiveRes = await fetch('https://remotive.com/api/remote-jobs?limit=25');
      const remotiveData = await remotiveRes.json();
      const remotiveJobs = (remotiveData.jobs || []).map(job => ({
        id: 'rem-' + job.id,
        title: job.title,
        company: job.company_name,
        location: job.candidate_required_location || 'Remote',
        jobType: job.job_type ? job.job_type.replace('_', '-') : 'Full-time',
        url: job.url,
        source: 'Remotive',
        date: job.publication_date
      }));
      allJobs = allJobs.concat(remotiveJobs);
    } catch (e) {
      console.log('Remotive API failed:', e.message);
    }

    // 2. Arbeitnow API
    try {
      const arbeitRes = await fetch('https://www.arbeitnow.com/api/job-board-api');
      const arbeitData = await arbeitRes.json();
      const arbeitJobs = (arbeitData.data || []).slice(0, 25).map(job => ({
        id: 'arb-' + job.slug,
        title: job.title,
        company: job.company_name,
        location: job.location || (job.remote ? 'Remote' : 'Europe'),
        jobType: job.job_types && job.job_types.length > 0 ? job.job_types[0] : 'Full-time',
        url: job.url,
        source: 'Arbeitnow',
        date: new Date(job.created_at * 1000).toISOString()
      }));
      allJobs = allJobs.concat(arbeitJobs);
    } catch (e) {
      console.log('Arbeitnow API failed:', e.message);
    }

    // simple filtering
    const filtered = allJobs.filter(job => {
      const matchSearch = !search ||
        job.title.toLowerCase().includes(search) ||
        job.company.toLowerCase().includes(search);

      const matchLocation = !location ||
        job.location.toLowerCase().includes(location);

      const matchType = !type ||
        job.jobType.toLowerCase().includes(type);

      return matchSearch && matchLocation && matchType;
    });

    res.json(filtered);
  } catch (err) {
    console.log(err);
    res.status(500).json({ message: 'Failed to load jobs' });
  }
});

module.exports = router;