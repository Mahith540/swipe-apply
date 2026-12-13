// Lets the app import the pure-TS modules shared with the Supabase functions
// (skills dictionary, resume parser, fit scorer) instead of keeping copies.
const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
config.watchFolders = [...(config.watchFolders ?? []), path.resolve(__dirname, '../../supabase/functions/_shared')];

module.exports = config;
