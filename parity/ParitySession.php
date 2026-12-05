<?php
defined('BASEPATH') OR exit('No direct script access allowed');

/*
 * Tracker B0 parity run (Docker image only): gives PHP's database session the same
 * time zone and sql_mode as Node's (DB_TIMEZONE, DB_SQL_MODE), so both read the
 * local copy the same way.
 */
class ParitySession
{
	public function apply()
	{
		$CI =& get_instance();
		if (!isset($CI->db) || !is_object($CI->db)) {
			return;
		}
		$CI->db->query(
			'SET time_zone = ' . $CI->db->escape(getenv('DB_TIMEZONE') ?: '+05:30')
			. ', sql_mode = ' . $CI->db->escape(getenv('DB_SQL_MODE') ?: 'NO_ENGINE_SUBSTITUTION')
		);
	}
}
