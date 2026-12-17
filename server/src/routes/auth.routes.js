'use strict';

const express = require('express');
const { login, me } = require('../controllers/auth.controller');
const { requireAdmin } = require('../middlewares/auth');

const router = express.Router();

router.post('/login', login);
router.get('/me', requireAdmin, me);

module.exports = router;
