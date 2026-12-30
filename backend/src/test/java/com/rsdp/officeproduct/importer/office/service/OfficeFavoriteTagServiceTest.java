package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.common.AccessDeniedException;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.entity.OfficeUser;
import com.rsdp.officeproduct.importer.office.entity.OfficeFavoriteItem;
import com.rsdp.officeproduct.importer.office.mapper.OfficeFavoriteItemMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeFavoriteTagMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeProductBundleMapper;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;

class OfficeFavoriteTagServiceTest {
    private final CurrentUserService users = mock(CurrentUserService.class);
    private final OfficeFavoriteTagMapper tags = mock(OfficeFavoriteTagMapper.class);
    private final OfficeFavoriteItemMapper favoriteItems = mock(OfficeFavoriteItemMapper.class);
    private final OfficeProductBundleMapper bundles = mock(OfficeProductBundleMapper.class);
    private final OfficeFavoriteTagService service = new OfficeFavoriteTagService(users, tags, favoriteItems, bundles);

    @Test
    void listGroupsRowsByTypeAndItemWithoutMixingAccounts() {
        authenticate("U1");
        when(tags.list("U1")).thenReturn(List.of(
            new OfficeFavoriteTagMapper.Row("PRODUCT", "P1", "洽谈"),
            new OfficeFavoriteTagMapper.Row("PRODUCT", "P1", "木质"),
            new OfficeFavoriteTagMapper.Row("BUNDLE", "B1", "会议区")));

        assertEquals(List.of(
            new OfficeFavoriteTagService.FavoriteTags("PRODUCT", "P1", List.of("洽谈", "木质")),
            new OfficeFavoriteTagService.FavoriteTags("BUNDLE", "B1", List.of("会议区"))), service.list());
        verify(tags, never()).list("U2");
    }

    @Test
    void saveTrimsDeduplicatesAndPreservesRequestedOrder() {
        authenticate("U1");
        favoriteProduct("P1");

        var result = service.save(" product ", " P1 ", java.util.Arrays.asList(" 洽谈 ", "木质", "洽谈", "", null));

        assertEquals(new OfficeFavoriteTagService.FavoriteTags("PRODUCT", "P1", List.of("洽谈", "木质")), result);
        verify(favoriteItems).lockProduct("U1", "P1");
        verify(tags).delete("U1", "PRODUCT", "P1");
        verify(tags).add("U1", "PRODUCT", "P1", "洽谈");
        verify(tags).add("U1", "PRODUCT", "P1", "木质");
        verifyNoMoreInteractions(tags);
    }

    @Test
    void duplicateAndBlankValuesDoNotConsumeTheNormalizedTagLimit() {
        authenticate("U1");
        favoriteProduct("P1");

        var result = service.save("PRODUCT", "P1", java.util.Collections.nCopies(21, " 洽谈 "));

        assertEquals(List.of("洽谈"), result.tags());
        verify(tags).add("U1", "PRODUCT", "P1", "洽谈");
    }

    @Test
    void saveRejectsMoreThanTwentyTagsAndLongValuesBeforeWriting() {
        authenticate("U1");
        favoriteProduct("P1");
        var many = new ArrayList<String>();
        for (int index = 0; index < 21; index++) many.add("标签" + index);

        assertThrows(BusinessException.class, () -> service.save("PRODUCT", "P1", many));
        assertThrows(BusinessException.class, () -> service.save("PRODUCT", "P1", List.of("标".repeat(31))));
        assertThrows(BusinessException.class, () -> service.save("PRODUCT", "P1", null));
        verify(tags, never()).delete(anyString(), anyString(), anyString());
    }

    @Test
    void saveRejectsProductThatIsNotPersonalFavorite() {
        authenticate("U1");
        when(favoriteItems.findByUserId("U1")).thenReturn(List.of());

        assertThrows(BusinessException.class,
            () -> service.save("PRODUCT", "OTHER-ACCOUNT-PRODUCT", List.of("不应写入")));
        verify(tags, never()).add(anyString(), anyString(), anyString(), anyString());
    }

    @Test
    void bundleTagsRequirePersonalRatherThanOnlyProjectFavorite() {
        authenticate("U1");
        when(bundles.listFavorites("U1")).thenReturn(List.of(
            new OfficeProductBundleMapper.FavoriteRow("B1", "PROJECT", "PROJECT-A")));

        assertThrows(BusinessException.class, () -> service.save("BUNDLE", "B1", List.of("越权")));
        when(bundles.listFavorites("U1")).thenReturn(List.of(
            new OfficeProductBundleMapper.FavoriteRow("B1", "PERSONAL", "")));
        assertEquals(List.of("会议区"), service.save("BUNDLE", "B1", List.of("会议区")).tags());
        verify(tags, times(2)).lock("U1", "BUNDLE", "B1");
    }

    @Test
    void anonymousUserCannotReadOrSaveTags() {
        when(users.authEnabled()).thenReturn(true);
        when(users.currentUser()).thenReturn(null);

        assertThrows(AccessDeniedException.class, service::list);
        assertThrows(AccessDeniedException.class, () -> service.save("PRODUCT", "P1", List.of()));
        verifyNoInteractions(tags, favoriteItems, bundles);
    }

    @Test
    void invalidTypeIsRejectedBeforeAnyDatabaseAccess() {
        authenticate("U1");
        assertThrows(BusinessException.class, () -> service.save("PROJECT", "P1", List.of()));
        verifyNoInteractions(tags, favoriteItems, bundles);
    }

    private void authenticate(String userId) {
        var user = new OfficeUser();
        user.setUserId(userId);
        when(users.authEnabled()).thenReturn(true);
        when(users.currentUser()).thenReturn(user);
    }

    private void favoriteProduct(String productId) {
        var item = new OfficeFavoriteItem();
        item.setRspuId(productId);
        when(favoriteItems.findByUserId("U1")).thenReturn(List.of(item));
    }
}
