<?php
require __DIR__ . '/pathstorm.php';
require __DIR__ . '/shop.php';

pathstorm_drive([
    'reset' => function () {
        $db = db();
        $db->exec('DROP TABLE IF EXISTS kids, items, orders, audit');
        $db->exec('CREATE TABLE items (id INT PRIMARY KEY, stock INT NOT NULL)');
        $db->exec('CREATE TABLE orders (customer VARCHAR(20) PRIMARY KEY, status VARCHAR(20) NOT NULL)');
        $db->exec('CREATE TABLE audit (id INT AUTO_INCREMENT PRIMARY KEY, note VARCHAR(100))');
        $db->exec('INSERT INTO items VALUES (1, 1)');
        $db->exec("INSERT INTO orders VALUES ('ann', 'none'), ('bob', 'none')");
        // more setup
    },
    'observe' => function () {
        $db = db();
        $orders = $db->query('SELECT customer, status FROM orders')->fetchAll(PDO::FETCH_KEY_PAIR);
        return ['stock' => (int) $db->query('SELECT stock FROM items WHERE id = 1')->fetchColumn(), 'ann' => $orders['ann'], 'bob' => $orders['bob']];
    },
    'sql' => fn (string $q) => db()->query($q)->fetchAll(),
    'steps' => [
        'buy_ann' => fn () => buy('ann'), 'buy_bob' => fn () => buy('bob'),
        'cancel_ann' => fn () => cancel('ann'), 'cancel_bob' => fn () => cancel('bob'),
    ],
]);
