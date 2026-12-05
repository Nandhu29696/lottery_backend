<?php
defined('BASEPATH') OR exit('No direct script access allowed');

/*
 * Tracker B0 parity run: replaces config/database.php IN THE DOCKER IMAGE ONLY.
 * Same settings as the original file, except the connection, which is read from the
 * environment (backend-node/.env.e2e: the local copy of the database). The original's
 * credentials are never copied here. "localhost" in .env.e2e means this computer, which a
 * container reaches as host.docker.internal.
 */
$host = getenv('DB_HOST') ?: 'localhost';
if (in_array($host, array('localhost', '127.0.0.1', '::1'), TRUE)) {
	$host = 'host.docker.internal';
}

$active_group = 'default';
$query_builder = TRUE;

$db['default'] = array(
	'dsn'	=> '',
	'hostname' => $host,
	'port' => (int) (getenv('DB_PORT') ?: 3306),
	'username' => getenv('DB_USER') ?: '',
	'password' => getenv('DB_PASSWORD') ?: '',
	'database' => getenv('DB_NAME') ?: '',
	'dbdriver' => 'mysqli',
	'dbprefix' => '',
	'pconnect' => FALSE,
	'db_debug' => (ENVIRONMENT !== 'development'),
	'cache_on' => FALSE,
	'cachedir' => '',
	'char_set' => 'utf8',
	'dbcollat' => 'utf8_general_ci',
	'swap_pre' => '',
	'encrypt' => FALSE,
	'compress' => FALSE,
	'stricton' => FALSE,
	'failover' => array(),
	'save_queries' => TRUE
);
