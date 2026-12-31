<?php
require __DIR__ . '/pathstorm.php';
require __DIR__ . '/coupon.php';

pathstorm_drive([
    'reset' => function () {
        $db = db();
        $db->exec('CREATE TABLE IF NOT EXISTS coupons (id INT PRIMARY KEY, used INT NOT NULL)');
        $db->exec('CREATE TABLE IF NOT EXISTS discounts (id INT AUTO_INCREMENT PRIMARY KEY)');
        $db->exec('DELETE FROM discounts');
        $db->exec('REPLACE INTO coupons VALUES (1, 0)');
    },
    'observe' => fn () => [
        'coupon used' => (bool) db()->query('SELECT used FROM coupons WHERE id = 1')->fetchColumn(),
        'discounts' => (int) db()->query('SELECT COUNT(*) FROM discounts')->fetchColumn(),
    ],
    'sql' => fn (string $q) => db()->query($q)->fetchAll(),
    'steps' => ['redeem_a' => fn () => redeem(), 'redeem_b' => fn () => redeem()],
]);
