<?php
/**
 * Driver for `pathstorm follow`, to copy into a project. It runs as it is, on the small sample below.
 * Change the three places marked CHANGE. One JSON object per line comes in and one goes out; the tool does the killing.
 */
declare(strict_types=1);

$tmp = getenv('PATHSTORM_TMP');
set_error_handler(fn (int $no, string $text) => throw new ErrorException($text, 0, $no));

/* CHANGE 1: load your code instead of this sample, from the folder the tool starts you in:
 *   require getcwd() . '/vendor/autoload.php';
 */
function openStore(string $file): PDO {
    $db = new PDO("sqlite:$file", null, null, [PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]);
    $db->exec('CREATE TABLE IF NOT EXISTS payments (order_id TEXT PRIMARY KEY, bank_key TEXT NOT NULL, state TEXT NOT NULL)');
    return $db;
}
function request(PDO $db, string $order): string {
    $add = $db->prepare("INSERT OR IGNORE INTO payments VALUES (?, ?, 'open')");
    $add->execute([$order, bin2hex(random_bytes(8))]);
    return $add->rowCount() ? 'Accepted' : 'Known';
}
function settleOpen(PDO $db, object $bank): int {
    $open = $db->query("SELECT * FROM payments WHERE state = 'open'")->fetchAll();
    foreach ($open as $p) {
        $bank->charge($p['bank_key']);
        $db->prepare("UPDATE payments SET state = 'paid' WHERE order_id = ?")->execute([$p['order_id']]);
    }
    return count($open);
}

/** A new line first: the project may have printed half a line before. */
function say(array $reply): void { fwrite(STDOUT, "\n" . json_encode($reply) . "\n"); }
/** Say where we are and never come back. The tool kills this process then. */
function standStill(int $id, string $stop): never { say(['id' => $id, 'stopped' => $stop]); while (true) sleep(60); }

/** The world outside, handed to the code. What it did stands in a file, for it does not forget when our process dies. */
$bank = new class("$tmp/bank") {
    public ?Closure $afterCharge = null;
    public function __construct(private string $file) {}
    public function keys(): array { return file_exists($this->file) ? file($this->file, FILE_IGNORE_NEW_LINES) : []; }
    public function charge(string $key): void {
        if (!in_array($key, $this->keys(), true)) file_put_contents($this->file, "$key\n", FILE_APPEND);
        if ($this->afterCharge) ($this->afterCharge)();
    }
};

/* CHANGE 2: the steps of your plan. Each calls the real code and says what came out. */
$steps = [
    'Asks' => fn (PDO $db) => request($db, 'order-1'),
    'Charges' => fn (PDO $db) => settleOpen($db, $bank) ? 'Charged' : 'Nothing',
];

/* CHANGE 3: every fact and note of the plan, read from the store and the stand-ins, over a connection of its own. */
$status = function () use ($tmp, $bank): array {
    $state = (new PDO("sqlite:$tmp/shop.db"))->query("SELECT state FROM payments WHERE order_id = 'order-1'")->fetchColumn();
    return ['facts' => ['record' => ['open' => 'Open', 'paid' => 'Paid'][$state] ?? 'None'], 'notes' => ['taken' => count($bank->keys())]];
};

while (($line = fgets(STDIN)) !== false) {
    $ask = json_decode($line, true);
    $id = $ask['id'];
    $stop = $ask['stop'] ?? null;
    try {
        // For "start" the tool has emptied PATHSTORM_TMP. For "resume" it holds what the dead process has left.
        if ($ask['do'] !== 'step') {
            $db = openStore("$tmp/shop.db");
            say(['id' => $id, 'status' => $status()]);
            continue;
        }
        $bank->afterCharge = $stop === 'after-answer' ? fn () => standStill($id, $stop) : null;
        $answer = $steps[$ask['step']]($db);
        if ($stop === 'after-write') standStill($id, $stop);
        say(['id' => $id, 'answer' => $answer, 'status' => $status()]);
    } catch (Throwable $e) {
        say(['id' => $id, 'error' => $e->getMessage()]);
    }
}
