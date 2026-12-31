<?php
// The same shop. Looking at the stock now locks the row until the order is written.
function db(): PDO
{
    $dsn = sprintf('mysql:host=%s;port=%s;dbname=%s;charset=utf8mb4', getenv('PATHSTORM_DB_HOST'), getenv('PATHSTORM_DB_PORT'), getenv('PATHSTORM_DB_NAME'));
    return new PDO($dsn, getenv('PATHSTORM_DB_USER'), getenv('PATHSTORM_DB_PASSWORD'), [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
}

function buy(string $customer): bool
{
    $db = db();
    $db->beginTransaction();
    $stock = (int) $db->query('SELECT stock FROM items WHERE id = 1 FOR UPDATE')->fetchColumn();
    $order = $db->prepare('SELECT status FROM orders WHERE customer = ?');
    $order->execute([$customer]);
    if ($stock < 1 || $order->fetchColumn() !== 'none') {
        $db->rollBack();
        return false;
    }
    $db->exec('UPDATE items SET stock = stock - 1 WHERE id = 1');
    $db->prepare("UPDATE orders SET status = 'paid' WHERE customer = ?")->execute([$customer]);
    $db->commit();
    return true;
}

function cancel(string $customer): bool
{
    $db = db();
    $db->beginTransaction();
    $change = $db->prepare("UPDATE orders SET status = 'cancelled' WHERE customer = ? AND status = 'paid'");
    $change->execute([$customer]);
    if ($change->rowCount() !== 1) {
        $db->rollBack();
        return false;
    }
    $db->exec('UPDATE items SET stock = stock + 1 WHERE id = 1');
    $db->commit();
    return true;
}
