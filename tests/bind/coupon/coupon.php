<?php
// The coupon of engine/template: used at most once, the row stays locked until the order is written.
function db(): PDO
{
    $dsn = sprintf('mysql:host=%s;port=%s;dbname=%s', getenv('PATHSTORM_DB_HOST'), getenv('PATHSTORM_DB_PORT'), getenv('PATHSTORM_DB_NAME'));
    return new PDO($dsn, getenv('PATHSTORM_DB_USER'), getenv('PATHSTORM_DB_PASSWORD'));
}

function redeem(): bool
{
    $db = db();
    $db->beginTransaction();
    if ($db->query('SELECT used FROM coupons WHERE id = 1 FOR UPDATE')->fetchColumn()) {
        $db->rollBack();
        return false;
    }
    $db->exec('UPDATE coupons SET used = 1 WHERE id = 1');
    $db->exec('INSERT INTO discounts VALUES ()');
    $db->commit();
    return true;
}
