<?php
function pay($db, $bank, int $order): string
{
    if ($db->value('SELECT paid FROM orders WHERE id = ?', $order)) return 'paid already';
    $bank->charge($order, "order-$order");
    $db->run('UPDATE orders SET paid = 1 WHERE id = ?', $order);
    return 'paid';
}
