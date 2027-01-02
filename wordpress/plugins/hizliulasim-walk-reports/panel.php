<?php
namespace HU\WalkReports;
defined('ABSPATH') || exit;
?>
<div class="wrap hu-wr">
    <h1>Yaya Bildirimleri</h1>
    <p>Kaldırım ve rampa bildirimlerini haritada inceleyin. Kararlar bir sonraki rota hesabında uygulanır.</p>
    <?php if (isset($_GET['saved'])) : ?>
        <div class="notice notice-success is-dismissible"><p>Karar kaydedildi.</p></div>
    <?php endif; ?>
    <nav aria-label="Bildirim durumu">
        <?php foreach (GROUPS as $key => $label) : ?>
            <a href="<?= esc_url(url($key)) ?>" <?= $group === $key ? 'aria-current="page"' : '' ?>>
                <?= esc_html($label) ?> <b><?= count($groups[$key]) ?></b>
            </a>
        <?php endforeach; ?>
    </nav>
    <?php if (!$item) : ?>
        <div class="wr-empty">Bu listede bildirim yok.</div>
    <?php else : ?>
    <div class="wr-layout">
        <div class="wr-list" aria-label="Bildirimler">
            <?php foreach ($rows as $id => $row) : ?>
                <a href="<?= esc_url(url($group, $id)) ?>" data-point="<?= esc_attr(implode(',', $row['coordinate'])) ?>"
                   <?= $id === $selected ? 'aria-current="true"' : '' ?>>
                    <strong><?= $row['scope'] !== null ? 'Test · ' : '' ?><?= esc_html($row['street']) ?></strong>
                    <span>Kaldırım · <?= esc_html(ANSWERS[$row['sidewalk']]) ?> &nbsp; Rampa · <?= esc_html(ANSWERS[$row['ramp']]) ?></span>
                    <small><?= esc_html(wp_date('d.m.Y H:i', strtotime($row['receivedAt']))) ?> · <?= $row['profile'] === 'wheelchair' ? 'Tekerlekli sandalye' : 'Bebek arabası' ?></small>
                </a>
            <?php endforeach; ?>
        </div>
        <section class="wr-detail">
            <div id="hu-wr-map" aria-label="Bildirim konumu"></div>
            <div class="wr-body">
                <h2><?= esc_html($item['street']) ?></h2>
                <?php if ($item['scope'] !== null) : ?><p><strong>Test bildirimi · Bu karar yalnızca ilgili test oturumunu etkiler.</strong></p><?php endif; ?>
                <small><?= esc_html(implode(', ', $item['coordinate'])) ?> · <?= $item['profile'] === 'wheelchair' ? 'Tekerlekli sandalye' : 'Bebek arabası' ?></small>
                <dl>
                    <div><dt>Kaldırım</dt><dd><?= esc_html(ANSWERS[$item['sidewalk']]) ?></dd></div>
                    <div><dt>Rampa</dt><dd><?= esc_html(ANSWERS[$item['ramp']]) ?></dd></div>
                </dl>
                <?php if ($item['note'] !== '') : ?><p class="wr-note"><?= esc_html($item['note']) ?></p><?php endif; ?>
                <?php if ($related) : ?>
                    <details class="wr-related">
                        <summary>Aynı noktadaki diğer bildirimler (<?= count($related) ?>)</summary>
                        <?php foreach ($related as [$key, $id, $entry]) : ?>
                            <a href="<?= esc_url(url($key, $id)) ?>">
                                <?= esc_html(GROUPS[$key]) ?> · Kaldırım <?= esc_html(ANSWERS[$entry['sidewalk']]) ?> · Rampa <?= esc_html(ANSWERS[$entry['ramp']]) ?>
                            </a>
                        <?php endforeach; ?>
                    </details>
                <?php endif; ?>
                <p class="wr-impact"><?php
                    if ($group === 'rejected') echo 'Bu bildirim rotalara etki etmez.';
                    elseif (blocked($item))
                        echo 'Onaylı engel varsa iki tercihte de bu noktadan geçilmez. Alternatif bulunamazsa rota sunulmaz.';
                    else echo 'Bu noktadaki onaylı engeller önceliklidir. Olumlu bildirim benzer rotalar arasında seçim yapmayı sağlar. Tek başına navigasyonu açmaz.';
                ?></p>
                <form action="<?= esc_url(admin_url('admin-post.php')) ?>" method="post">
                    <input type="hidden" name="action" value="hu_walk_decide">
                    <input type="hidden" name="item" value="<?= esc_attr($selected) ?>">
                    <input type="hidden" name="revision" value="<?= (int) $revision ?>">
                    <?php wp_nonce_field(PAGE . '-' . $selected . '-' . $revision); ?>
                    <?php if ($group === 'pending') : ?>
                        <button type="submit" name="decision" value="approved">Onayla</button>
                        <button type="submit" name="decision" value="rejected">Reddet</button>
                    <?php else : ?>
                        <button type="submit" name="decision" value="pending">İncelemeye geri al</button>
                    <?php endif; ?>
                </form>
            </div>
        </section>
    </div>
    <?php endif; ?>
</div>
