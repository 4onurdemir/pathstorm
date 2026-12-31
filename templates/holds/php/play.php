<?php
/**
 * Plays one order of events on the real code. `pathstorm holds` starts it once per order, in the folder of the old or
 * the new code. As it stands it plays the small example in sample/. Change the three places marked CHANGE, then delete sample/.
 *
 * Laravel: put this at the top of act() and result(), and "vendor" into "carry" of the settings (never a link to it):
 *   require getcwd().'/vendor/autoload.php';
 *   $app = require getcwd().'/bootstrap/app.php';
 *   $app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
 *   config(['database.connections.mysql.port' => ...]);                  // a throwaway database, never the real one
 *   $app->instance(App\Services\PaymentClient::class, new Bank());       // the stand-in
 *   DB::listen(fn ($q) => str_starts_with($q->sql, 'update `orders`') && stand('marked'));
 * and call the real entry: a job with dispatch_sync(), a command with Artisan::call(), a controller through the HTTP kernel.
 */
error_reporting(E_ALL);
define('EVIDENCE', getenv('PATHSTORM_EVIDENCE'));
define('TMP', getenv('PATHSTORM_TMP'));
[$mode, $me, $role, $stopAt] = array_slice($argv, 1) + ['play', '', '', '-'];

function say(string $line): void { file_put_contents(EVIDENCE, $line."\n", FILE_APPEND | LOCK_EX); }
function said(string $line): bool { return in_array($line, file(EVIDENCE, FILE_IGNORE_NEW_LINES), true); }

// ---- CHANGE 1: fresh data, and stand-ins for outside services only ------------------------------------------------
class Db
{
    public PDO $pdo;
    public function __construct() { $this->pdo = new PDO('sqlite:'.TMP.'/shop.db', options: [PDO::ATTR_TIMEOUT => 5]); }
    public function value(string $sql, ...$values) { $s = $this->pdo->prepare($sql); $s->execute($values); return $s->fetchColumn(); }
    public function run(string $sql, ...$values): void
    {
        $this->pdo->prepare($sql)->execute($values);
        if (str_starts_with($sql, 'UPDATE orders')) stand('marked');
    }
}
function fresh_data(): void { (new Db())->pdo->exec('CREATE TABLE orders (id INTEGER PRIMARY KEY, paid INTEGER NOT NULL); INSERT INTO orders VALUES (1, 0)'); }

/** Stand-in for the payment service. Like the real one it takes the money once per key. */
class Bank
{
    public static function charges(): array { return is_file(TMP.'/charges') ? file(TMP.'/charges', FILE_IGNORE_NEW_LINES) : []; }
    public function charge(int $order, ?string $key = null): void
    {
        if ($key === null || !in_array($key, self::charges(), true)) file_put_contents(TMP.'/charges', ($key ?? 'no-key')."\n", FILE_APPEND);
        stand('charged');
    }
}

// ---- CHANGE 2: call the real entry points; stand('<write id>') right behind each write ----------------------------
function act(string $who): string
{
    require getcwd().'/pay.php';   // the code under test, never the folder of this file
    // $who is "checkout" or "retry-job"; in this example both call the same function
    return pay(new Db(), new Bank(), 1);
}

// ---- CHANGE 3: read the stored result -----------------------------------------------------------------------------
function result(): bool
{
    $taken = count(Bank::charges());
    $paid = (new Db())->value('SELECT paid FROM orders');
    $broken = $taken > 1;
    say('rule '.($broken ? 'broken' : 'holds')." charges=$taken");
    say($paid ? 'work finished the order is marked as paid' : 'work stuck the order is not paid');
    return $broken;
}

// ---- The rest can stay --------------------------------------------------------------------------------------------
/** In the child: stand still behind this write until the parent lets go, or kills. */
function stand(string $write): void
{
    global $me, $stopAt;
    if ($stopAt !== $write || said("at $me $write")) return;
    say("at $me $write");
    while (!file_exists(TMP."/go-$me")) { usleep(10000); clearstatcache(); }
}
function start(string $name, string $who, string $stop = '-')
{
    return proc_open([PHP_BINARY, __FILE__, 'act', $name, $who, $stop], [1 => STDERR, 2 => STDERR], $pipes);
}
/** Its status once it has ended; null if it still runs after so many seconds. */
function ended($child, float $seconds = 1e9): ?array
{
    for ($from = microtime(true); microtime(true) - $from < $seconds; usleep(10000)) { $s = proc_get_status($child); if (!$s['running']) return $s; }
    return null;
}
function until(string $line, $child): void { while (!said($line) && proc_get_status($child)['running']) usleep(10000); }
function overlap(string $stop, string $second): void
{
    $a = start('a', 'checkout', $stop);
    until("at a $stop", $a);
    $b = start('b', $second);
    if (ended($b, 3) === null) say('waited b');   // otherwise it is done in a fraction of that time
    touch(TMP.'/go-a');
    ended($a); ended($b);
}
function dies(string $stop): void
{
    $a = start('a', 'checkout', $stop);
    until("at a $stop", $a);
    proc_terminate($a, 9);
    if ((ended($a)['termsig'] ?? 0) === 9) say('killed a SIGKILL');
    ended(start('a2', 'retry-job'));   // what really starts again in your program
}
function once(): void { ended(start('a', 'checkout')); }

if ($mode === 'act') {
    say("begin $me $role");
    try { $answer = act($role); } catch (Throwable $e) { fwrite(STDERR, $e."\n"); $answer = 'error '.strtok($e->getMessage(), "\n"); }
    say("end $me $answer");
    exit(0);
}
fresh_data();
if (getenv('PATHSTORM_CALM') === '1') once();
else match (getenv('PATHSTORM_CASE')) {
    'two-clicks' => overlap('charged', 'checkout'),
    'job-meets-click' => overlap('charged', 'retry-job'),
    'dies-charged' => dies('charged'),
    'dies-marked' => dies('marked'),
    'comes-twice' => [once(), ended(start('b', 'checkout'))],
};
exit(result() ? 1 : 0);
