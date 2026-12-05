package com.englishlearning.features.category.service;
import org.junit.jupiter.api.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import com.englishlearning.features.category.repository.CategoryRepository;
import com.englishlearning.features.user.service.*;
import com.englishlearning.features.user.entity.User.Role;
import java.util.*;
import java.time.*;
class CategoryServiceTests {
 CategoryRepository repo=mock(CategoryRepository.class);CurrentAccountService accounts=mock(CurrentAccountService.class);UserCredentialService users=mock(UserCredentialService.class);
 CategoryService service=new CategoryService(repo,accounts,users,Clock.systemUTC());
 @Test void validatesUnicodeAndAsciiTrimming(){assertEquals("École",CategoryService.name("  École  "));assertEquals("😀".repeat(100),CategoryService.name("😀".repeat(100)));for(Object n:List.of("", "   ","a\tb","a\u007fb","a\u0085b","x".repeat(101),"\ud800",true))assertThrows(CategoryFailure.class,()->CategoryService.name(n));assertThrows(CategoryFailure.class,()->CategoryService.name(null));}
 @Test void rejectsUnknownNullAndEmptyUpdates(){for(Map<String,Object> m:List.<Map<String,Object>>of(Map.of(),Map.of("id",1),Map.of("active","true"),Collections.singletonMap("name",null)))assertThrows(CategoryFailure.class,()->CategoryService.validate(m));}
 @Test void serviceRechecksRoleVerificationAndLock(){for(var a:List.of(new AccountSnapshot(1L,Role.STUDENT,false,true,false),new AccountSnapshot(1L,Role.TEACHER,false,true,false),new AccountSnapshot(1L,Role.ADMIN,false,false,false),new AccountSnapshot(1L,Role.ADMIN,true,true,false))){when(accounts.findById(1L)).thenReturn(Optional.of(a));when(users.lockAccountById(1L)).thenReturn(Optional.of(a));assertThrows(CategoryFailure.class,()->service.list(1L,0,20,null));assertThrows(CategoryFailure.class,()->service.create(1L,Map.of("name","Valid")));}verifyNoInteractions(repo);}
 @Test void paginationAndMissingCategory(){var admin=new AccountSnapshot(1L,Role.ADMIN,false,true,false);when(accounts.findById(1L)).thenReturn(Optional.of(admin));when(users.lockAccountById(1L)).thenReturn(Optional.of(admin));for(int size:new int[]{0,101})assertThrows(CategoryFailure.class,()->service.list(1L,0,size,null));assertThrows(CategoryFailure.class,()->service.list(1L,Integer.MAX_VALUE,100,null));when(repo.find(9,true)).thenReturn(Optional.empty());assertEquals(CategoryFailure.Reason.MISSING,assertThrows(CategoryFailure.class,()->service.update(1L,9,Map.of("active",false))).reason());}
 @Test void validatesAndTrimsSearchBeforeFilteredPagination(){
  when(accounts.findById(1L)).thenReturn(Optional.of(new AccountSnapshot(1L,Role.ADMIN,false,true,false)));
  for(String term:List.of("q".repeat(101),"name\n","\t")){
   assertThrows(CategoryFailure.class,()->service.list(1L,0,20,false,term));
  }
  verifyNoInteractions(repo);
  var dto=new com.englishlearning.features.category.dto.CategoryDto(new com.englishlearning.common.api.ApiId(2L),"100%_IELTS",false,Instant.now(),Instant.now());
  when(repo.list(2,1,false,"%_iElTs")).thenReturn(List.of(dto,dto));
  var result=service.list(1L,2,1,false,"  %_iElTs  ");
  assertEquals(List.of(dto),result.items());
  assertEquals(2,result.page());
  assertTrue(result.hasNext());
  verify(repo).list(2,1,false,"%_iElTs");
 }
 @Test void deleteChecksReferencesBeforeRemoving(){
 when(users.lockAccountById(1L)).thenReturn(Optional.of(new AccountSnapshot(1L,Role.ADMIN,false,true,false)));
 var dto=new com.englishlearning.features.category.dto.CategoryDto(new com.englishlearning.common.api.ApiId(2L),"Keep",true,Instant.now(),Instant.now());
 when(repo.find(2L,true)).thenReturn(Optional.of(dto));when(repo.referenced(2L)).thenReturn(true);
 assertEquals(CategoryFailure.Reason.IN_USE,assertThrows(CategoryFailure.class,()->service.delete(1L,2L)).reason());verify(repo,never()).delete(anyLong());
 when(repo.referenced(2L)).thenReturn(false);when(repo.delete(2L)).thenReturn(1);service.delete(1L,2L);verify(repo).delete(2L);
 assertEquals(CategoryFailure.Reason.MISSING,assertThrows(CategoryFailure.class,()->service.delete(1L,9L)).reason());
 }
}
